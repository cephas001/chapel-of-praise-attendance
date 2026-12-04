// backend/lib/studentImport.js
//
// CSV roster import engine. The inspect/preview paths are read-only; only
// applyImportPlan writes. The core fields are upserted in bulk, and custom
// fields are stored in StudentFieldValue so new sheet columns never need DDL.

const { parse } = require("csv-parse/sync");

const prisma = require("../prismaClient");
const {
  CORE_FIELDS,
  CORE_KEYS,
  MAX_CELL_LENGTH,
  cleanCell,
  isBlank,
  headerToKey,
  normalizeMatric,
  normalizeProgrammeValue,
  parseLevel,
  suggestTargetForHeader,
  programmeHeaderIndices,
  departmentHeaderIndex,
} = require("./studentFields");

const MAX_ROWS = 20000;
const MAX_COLUMNS = 200;
const MAX_ERRORS = 500;
const BATCH_SIZE = 500;

const chunk = (items, size) => {
  const batches = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
};

const detectDelimiter = (text) => {
  const firstLine =
    text.split(/\r?\n/).find((line) => line.trim().length > 0) || "";
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;

  for (const character of firstLine) {
    if (character === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes && counts[character] !== undefined) {
      counts[character] += 1;
    }
  }

  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ",";
};

const parseCsvBuffer = (buffer, options = {}) => {
  const text = Buffer.isBuffer(buffer) ? buffer.toString("utf8") : String(buffer);
  const delimiter = options.delimiter || detectDelimiter(text);
  const headerRow = Math.max(1, Number(options.headerRow) || 1);

  let records;

  try {
    records = parse(text, {
      bom: true,
      delimiter,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: false,
      trim: false,
    });
  } catch (error) {
    return {
      fatal: true,
      message: `Could not read the CSV: ${error.message}`,
    };
  }

  if (records.length < headerRow) {
    return {
      fatal: true,
      message: `Header row ${headerRow} is beyond the end of the file.`,
    };
  }

  const rawHeader = records[headerRow - 1];
  if (!Array.isArray(rawHeader) || rawHeader.every((cell) => isBlank(cell))) {
    return {
      fatal: true,
      message: `Row ${headerRow} does not contain column headings.`,
    };
  }

  const data = records
    .slice(headerRow)
    .map((row, index) => ({
      row,
      rowNumber: headerRow + index + 1,
    }))
    .filter(({ row }) => row.some((cell) => !isBlank(cell)));

  if (data.length > MAX_ROWS) {
    return {
      fatal: true,
      message: `This file has ${data.length} data rows; the limit is ${MAX_ROWS}.`,
    };
  }

  const columnCount = Math.max(
    rawHeader.length,
    ...data.map(({ row }) => row.length),
  );

  if (columnCount > MAX_COLUMNS) {
    return {
      fatal: true,
      message: `This file has ${columnCount} columns; the limit is ${MAX_COLUMNS}.`,
    };
  }

  const headers = Array.from({ length: columnCount }, (_, index) => {
    const header = cleanCell(rawHeader[index]);
    return header || `Column ${index + 1}`;
  });

  return {
    fatal: false,
    headers,
    rawHeaders: Array.from({ length: columnCount }, (_, index) =>
      cleanCell(rawHeader[index]),
    ),
    rows: data.map(({ row }) => row),
    rowNumbers: data.map(({ rowNumber }) => rowNumber),
    headerRow,
    delimiter,
    totalRows: data.length,
  };
};

const inspectCsv = async (buffer, options = {}) => {
  const parsed = parseCsvBuffer(buffer, options);
  if (parsed.fatal) return parsed;

  const customFields = await prisma.studentField.findMany({
    orderBy: [{ display_order: "asc" }, { label: "asc" }],
  });

  const columns = parsed.headers.map((header, index) => {
    const samples = [];

    for (const row of parsed.rows) {
      const value = cleanCell(row[index]);
      if (value && !samples.includes(value)) samples.push(value);
      if (samples.length >= 3) break;
    }

    return {
      index,
      header,
      label: header,
      samples,
      suggested: suggestTargetForHeader(
        parsed.rawHeaders[index],
        customFields,
        index,
      ),
    };
  });

  return {
    fatal: false,
    file: {
      headerRow: parsed.headerRow,
      delimiter: parsed.delimiter === "\t" ? "tab" : parsed.delimiter,
      totalRows: parsed.totalRows,
    },
    columns,
    previewRows: parsed.rows.slice(0, 5).map((row) =>
      parsed.headers.map((_, index) => cleanCell(row[index])),
    ),
    customFields,
  };
};

const resolveMapping = (parsed, mapping, customFields) => {
  const fieldByKey = new Map(customFields.map((field) => [field.key, field]));
  const suggestions = parsed.headers.map((header, index) =>
    suggestTargetForHeader(parsed.rawHeaders[index], customFields, index),
  );

  const rawMapping = Array.isArray(mapping) && mapping.length > 0
    ? mapping
    : suggestions.map((suggestion, columnIndex) => ({
        columnIndex,
        targetType: suggestion.kind,
        targetKey: suggestion.key,
        label: suggestion.label,
      }));

  const resolved = [];
  const fatalErrors = [];
  const usedTargets = new Map();
  const newFields = [];

  for (const entry of rawMapping) {
    const columnIndex = Number(entry?.columnIndex);

    if (
      !Number.isInteger(columnIndex) ||
      columnIndex < 0 ||
      columnIndex >= parsed.headers.length
    ) {
      fatalErrors.push({
        reason: `Invalid column index ${entry?.columnIndex}.`,
      });
      continue;
    }

    const header = parsed.headers[columnIndex];
    let targetType = entry?.targetType;
    let targetKey = entry?.targetKey;
    let targetLabel = cleanCell(entry?.label || header);

    if (!targetType) {
      const fallback = suggestions[columnIndex];
      targetType = fallback.kind;
      targetKey = fallback.key;
      targetLabel = fallback.label;
    }

    if (targetType === "skip") continue;

    if (targetType === "core") {
      if (!CORE_KEYS.has(targetKey)) {
        fatalErrors.push({
          column: header,
          reason: `"${targetKey}" is not a core Student field.`,
        });
        continue;
      }
      const core = CORE_FIELDS.find((field) => field.key === targetKey);
      targetLabel = core?.label || targetLabel;
    } else if (targetType === "field") {
      if (!fieldByKey.has(targetKey)) {
        fatalErrors.push({
          column: header,
          reason: `The field "${targetKey}" does not exist.`,
        });
        continue;
      }
      targetLabel = fieldByKey.get(targetKey).label;
    } else if (targetType === "new") {
      const derivedKey = headerToKey(header, columnIndex);
      const existing = fieldByKey.get(derivedKey);

      if (CORE_KEYS.has(derivedKey)) {
        targetType = "core";
        targetKey = derivedKey;
        targetLabel =
          CORE_FIELDS.find((field) => field.key === derivedKey)?.label ||
          targetLabel;
      } else if (existing) {
        targetType = "field";
        targetKey = derivedKey;
        targetLabel = existing.label;
      } else {
        targetType = "new";
        targetKey = derivedKey;
        targetLabel = targetLabel || header;
      }
    } else {
      fatalErrors.push({
        column: header,
        reason: `Unknown mapping type "${targetType}".`,
      });
      continue;
    }

    const duplicateOf = usedTargets.get(targetKey);
    if (duplicateOf !== undefined) {
      fatalErrors.push({
        column: header,
        reason: `Both "${parsed.headers[duplicateOf]}" and "${header}" map to "${targetKey}".`,
      });
      continue;
    }

    usedTargets.set(targetKey, columnIndex);
    resolved.push({ columnIndex, header, targetType, targetKey, targetLabel });

    if (targetType === "new") {
      newFields.push({
        key: targetKey,
        label: targetLabel,
        display_order: 0,
      });
    }
  }

  const matricEntries = resolved.filter(
    (entry) => entry.targetType === "core" && entry.targetKey === "matric_number",
  );

  if (matricEntries.length !== 1) {
    fatalErrors.push({
      reason:
        matricEntries.length === 0
          ? "A Matric Number column is required."
          : "Only one Matric Number column may be selected.",
    });
  }

  if (fatalErrors.length > 0) return { fatalErrors };

  const maxOrder = customFields.reduce(
    (max, field) => Math.max(max, field.display_order || 0),
    0,
  );

  newFields.forEach((field, index) => {
    field.display_order = maxOrder + index + 1;
  });

  return {
    mapping: resolved,
    newFields,
    fieldByKey,
  };
};

const loadExistingState = async (matricNumbers, existingFields) => {
  const uniqueMatrics = [...new Set(matricNumbers)];
  const existingCore = new Map();
  const existingValues = new Map();

  for (const batch of chunk(uniqueMatrics, 1000)) {
    const students = await prisma.student.findMany({
      where: { matric_number: { in: batch } },
      select: {
        matric_number: true,
        first_name: true,
        last_name: true,
        department: true,
        level: true,
        hostel: true,
      },
    });

    for (const student of students) {
      existingCore.set(student.matric_number, student);
    }
  }

  const fieldById = new Map(existingFields.map((field) => [field.id, field]));
  const fieldIds = [...fieldById.keys()];

  if (fieldIds.length > 0 && uniqueMatrics.length > 0) {
    for (const batch of chunk(uniqueMatrics, 1000)) {
      const values = await prisma.studentFieldValue.findMany({
        where: {
          student_id: { in: batch },
          field_id: { in: fieldIds },
        },
        select: { student_id: true, field_id: true, value: true },
      });

      for (const row of values) {
        const field = fieldById.get(row.field_id);
        if (!field) continue;
        if (!existingValues.has(row.student_id)) {
          existingValues.set(row.student_id, new Map());
        }
        existingValues.get(row.student_id).set(field.key, row.value || "");
      }
    }
  }

  return { existingCore, existingValues };
};

const pushLimited = (list, item) => {
  if (list.length < MAX_ERRORS) list.push(item);
};

const planImport = async ({ buffer, fileName, mapping, options = {} }) => {
  const parsed = parseCsvBuffer(buffer, options);
  if (parsed.fatal) return { fatal: true, message: parsed.message };

  const customFields = await prisma.studentField.findMany({
    orderBy: [{ display_order: "asc" }, { label: "asc" }],
  });

  const resolved = resolveMapping(parsed, mapping, customFields);
  if (resolved.fatalErrors) {
    return {
      fatal: true,
      message: "Fix the column mapping before importing.",
      errors: resolved.fatalErrors,
    };
  }

  const { mapping: resolvedMapping, newFields } = resolved;
  const matricEntry = resolvedMapping.find(
    (entry) => entry.targetType === "core" && entry.targetKey === "matric_number",
  );
  // A roster may expose the FT/JUPEB/DE signal in a Programme, Entry Mode or
  // Department column, sometimes more than one at once. Collect every likely
  // column and use the first value that actually looks like an entry mode.
  const programmeIndices = [
    ...programmeHeaderIndices(parsed.headers),
    departmentHeaderIndex(parsed.headers),
    resolvedMapping.find(
      (entry) => entry.targetType === "core" && entry.targetKey === "department",
    )?.columnIndex,
    ...resolvedMapping
      .filter((entry) => {
        const header = entry.header.toLowerCase();
        return (
          header.includes("programme") ||
          header.includes("program ") ||
          header.includes("entry mode")
        );
      })
      .map((entry) => entry.columnIndex),
  ].filter(
    (index, position, list) =>
      Number.isInteger(index) && list.indexOf(index) === position,
  );

  const existingMatricRows = await prisma.student.findMany({
    select: { matric_number: true },
  });
  const existingMatricSet = new Set(
    existingMatricRows.map((row) => row.matric_number),
  );

  const errors = [];
  const warnings = [];
  const duplicateRows = new Map();
  const normalizedRows = [];
  let errorCount = 0;

  const pushError = (item) => {
    errorCount += 1;
    pushLimited(errors, item);
  };

  parsed.rows.forEach((row, index) => {
    const rowNumber = parsed.rowNumbers[index];
    const rawMatric = row[matricEntry.columnIndex];
    const programmeRaw =
      programmeIndices
        .map((index) => cleanCell(row[index]))
        .find((value) => normalizeProgrammeValue(value)) || "";
    const matric = normalizeMatric(rawMatric, programmeRaw);

    if (!matric.ok) {
      pushError({
        rowNumber,
        matric: cleanCell(rawMatric),
        column: matricEntry.header,
        reason: matric.reason,
      });
      return;
    }

    let ambiguous = false;

    if (
      matric.inferred &&
      !matric.programmeExplicit &&
      matric.programme === "FT"
    ) {
      const variants = ["FT", "JUPEB", "DE"]
        .map((prefix) => `${prefix}${matric.digits}`)
        .filter((candidate) => existingMatricSet.has(candidate));

      if (variants.some((candidate) => candidate !== matric.matric)) {
        ambiguous = true;
        pushError({
          rowNumber,
          matric: matric.matric,
          column: matricEntry.header,
          reason:
            "This digits-only matric could belong to FT, JUPEB, or DE. Add a Programme/Department value or use an explicit prefix.",
        });
      }
    }

    if (ambiguous) return;

    if (!duplicateRows.has(matric.matric)) {
      duplicateRows.set(matric.matric, []);
    }
    duplicateRows.get(matric.matric).push(rowNumber);

    if (matric.conflict) {
      warnings.push({
        rowNumber,
        matric: matric.matric,
        reason:
          "The explicit matric prefix differs from the Programme/Department value; the matric prefix was kept.",
      });
    }

    normalizedRows.push({
      rowNumber,
      matric: matric.matric,
      isNew: !existingMatricSet.has(matric.matric),
      row,
    });
  });

  const duplicates = [...duplicateRows.entries()]
    .filter(([, rows]) => rows.length > 1)
    .map(([matric, rows]) => ({ matric, rows }));

  if (duplicates.length > 0) {
    return {
      fatal: true,
      message:
        "The file contains duplicate matric numbers after normalisation. Fix them before importing.",
      errors: duplicates.slice(0, 50).map((duplicate) => ({
        matric: duplicate.matric,
        reason: `Rows ${duplicate.rows.join(", ")} normalise to the same matric number.`,
      })),
      duplicates,
    };
  }

  const { existingCore, existingValues } = await loadExistingState(
    normalizedRows.map((row) => row.matric),
    customFields,
  );

  const createMissing = options.createMissing !== false;
  const overwrite = options.overwrite === true;
  const rows = [];
  let rowsCreated = 0;
  let rowsMatched = 0;
  let rowsSkipped = 0;
  let cellsFilled = 0;
  let cellsSkipped = 0;
  let cellsConflicted = 0;

  for (const normalized of normalizedRows) {
    if (normalized.isNew && !createMissing) {
      rowsSkipped += 1;
      pushError({
        rowNumber: normalized.rowNumber,
        matric: normalized.matric,
        reason:
          "No matching student exists, and creating missing students is disabled.",
      });
      continue;
    }

    const values = { core: {}, fields: {} };
    const previousCore = existingCore.get(normalized.matric);
    const previousFields = existingValues.get(normalized.matric) || new Map();

    for (const entry of resolvedMapping) {
      if (entry.targetType === "core" && entry.targetKey === "matric_number") {
        continue;
      }

      const raw = normalized.row[entry.columnIndex];
      if (isBlank(raw)) continue;

      const text = cleanCell(raw);
      if (text.length > MAX_CELL_LENGTH) {
        pushError({
          rowNumber: normalized.rowNumber,
          matric: normalized.matric,
          column: entry.header,
          reason: `Value is longer than ${MAX_CELL_LENGTH} characters.`,
        });
        continue;
      }

      let value = text;

      if (entry.targetType === "core" && entry.targetKey === "level") {
        const level = parseLevel(text);
        if (!level.ok) {
          pushError({
            rowNumber: normalized.rowNumber,
            matric: normalized.matric,
            column: entry.header,
            reason: level.reason,
          });
          continue;
        }
        value = level.value;
      }

      const previous =
        normalized.isNew
          ? ""
          : entry.targetType === "core"
            ? previousCore?.[entry.targetKey] ?? ""
            : previousFields.get(entry.targetKey) ?? "";

      const previousText = previous == null ? "" : String(previous).trim();
      const valueText = value == null ? "" : String(value).trim();

      if (!previousText) {
        cellsFilled += 1;
      } else if (previousText === valueText) {
        cellsSkipped += 1;
      } else {
        cellsConflicted += 1;
        if (overwrite) {
          cellsFilled += 1;
        } else {
          cellsSkipped += 1;
        }
      }

      if (entry.targetType === "core") {
        values.core[entry.targetKey] = value;
      } else {
        values.fields[entry.targetKey] = value;
      }
    }

    if (normalized.isNew) rowsCreated += 1;
    else rowsMatched += 1;

    rows.push({
      rowNumber: normalized.rowNumber,
      matric: normalized.matric,
      isNew: normalized.isNew,
      values,
    });
  }

  const rowsRead = parsed.totalRows;
  const rowsValid = rows.length;
  rowsSkipped = rowsRead - rowsValid;

  return {
    fatal: false,
    fileName,
    options: { ...options, createMissing, overwrite },
    mapping: resolvedMapping,
    newFields,
    rows,
    errors,
    errorCount,
    warnings: warnings.slice(0, 100),
    warningCount: warnings.length,
    summary: {
      rowsRead,
      rowsValid,
      rowsCreated,
      rowsMatched,
      rowsSkipped,
      cellsFilled,
      cellsSkipped,
      cellsConflicted,
      fieldsToCreate: newFields.length,
      errorCount,
      warningCount: warnings.length,
    },
    parsed: {
      headers: parsed.headers,
      headerRow: parsed.headerRow,
      delimiter: parsed.delimiter,
      totalRows: parsed.totalRows,
    },
  };
};

const quote = (identifier) => `"${identifier}"`;

const insertCoreRows = async (tx, rows, coreKeys, overwrite) => {
  const columns = ["matric_number", ...coreKeys];

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const placeholders = [];
    const params = [];
    let parameter = 1;

    for (const row of batch) {
      const rowPlaceholders = [];
      for (const column of columns) {
        rowPlaceholders.push(`$${parameter}`);
        parameter += 1;
        params.push(
          column === "matric_number"
            ? row.matric
            : row.values.core[column] ?? null,
        );
      }
      placeholders.push(`(${rowPlaceholders.join(",")})`);
    }

    const columnSql = columns.map(quote).join(",");
    const conflictSql = coreKeys.length
      ? `DO UPDATE SET ${coreKeys
          .map((key) => {
            if (key === "level") {
              return overwrite
                ? `${quote(key)} = COALESCE(EXCLUDED.${quote(key)}, "Student".${quote(key)})`
                : `${quote(key)} = COALESCE("Student".${quote(key)}, EXCLUDED.${quote(key)})`;
            }
            return overwrite
              ? `${quote(key)} = COALESCE(NULLIF(BTRIM(EXCLUDED.${quote(key)}), ''), "Student".${quote(key)})`
              : `${quote(key)} = COALESCE(NULLIF(BTRIM("Student".${quote(key)}), ''), EXCLUDED.${quote(key)})`;
          })
          .join(", ")}`
      : "DO NOTHING";

    await tx.$executeRawUnsafe(
      `INSERT INTO "Student" (${columnSql}) VALUES ${placeholders.join(",")} ON CONFLICT ("matric_number") ${conflictSql}`,
      ...params,
    );
  }
};

const updateCoreRows = async (tx, rows, coreKeys, overwrite) => {
  if (coreKeys.length === 0) return;

  const columns = ["matric_number", ...coreKeys];
  const aliasColumns = columns.map(quote).join(",");

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const placeholders = [];
    const params = [];
    let parameter = 1;

    for (const row of batch) {
      const rowPlaceholders = [];
      for (const column of columns) {
        rowPlaceholders.push(`$${parameter}`);
        parameter += 1;
        params.push(
          column === "matric_number"
            ? row.matric
            : row.values.core[column] ?? null,
        );
      }
      placeholders.push(`(${rowPlaceholders.join(",")})`);
    }

    const setSql = coreKeys
      .map((key) => {
        if (key === "level") {
          return overwrite
            ? `${quote(key)} = COALESCE(v.${quote(key)}, s.${quote(key)})`
            : `${quote(key)} = COALESCE(s.${quote(key)}, v.${quote(key)})`;
        }
        return overwrite
          ? `${quote(key)} = COALESCE(NULLIF(BTRIM(v.${quote(key)}), ''), s.${quote(key)})`
          : `${quote(key)} = COALESCE(NULLIF(BTRIM(s.${quote(key)}), ''), v.${quote(key)})`;
      })
      .join(", ");

    await tx.$executeRawUnsafe(
      `UPDATE "Student" AS s SET ${setSql} FROM (VALUES ${placeholders.join(",")}) AS v(${aliasColumns}) WHERE s."matric_number" = v."matric_number"`,
      ...params,
    );
  }
};

const upsertFieldValues = async (tx, rows, fieldId, overwrite) => {
  if (rows.length === 0) return;

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const placeholders = [];
    const params = [];
    let parameter = 1;

    for (const row of batch) {
      placeholders.push(
        `($${parameter},$${parameter + 1},$${parameter + 2},NOW())`,
      );
      parameter += 3;
      params.push(row.matric, fieldId, row.value);
    }

    const fillSql = overwrite
      ? `"value" = COALESCE(NULLIF(EXCLUDED."value", ''), "StudentFieldValue"."value")`
      : `"value" = COALESCE(NULLIF(BTRIM("StudentFieldValue"."value"), ''), EXCLUDED."value")`;

    await tx.$executeRawUnsafe(
      `INSERT INTO "StudentFieldValue" ("student_id","field_id","value","updated_at") VALUES ${placeholders.join(",")} ON CONFLICT ("student_id","field_id") DO UPDATE SET ${fillSql}, "updated_at" = NOW()`,
      ...params,
    );
  }
};

const applyImportPlan = async (plan, { userId } = {}) => {
  if (plan.fatal) {
    throw new Error(plan.message || "The import plan is not valid.");
  }

  return prisma.$transaction(
    async (tx) => {
      let fields = await tx.studentField.findMany();
      let fieldByKey = new Map(fields.map((field) => [field.key, field]));
      let fieldsCreated = 0;

      for (const field of plan.newFields) {
        if (fieldByKey.has(field.key)) continue;

        const created = await tx.studentField.create({
          data: {
            key: field.key,
            label: field.label,
            display_order: field.display_order,
          },
        });
        fieldByKey.set(created.key, created);
        fieldsCreated += 1;
      }

      const coreKeys = plan.mapping
        .filter((entry) => entry.targetType === "core")
        .map((entry) => entry.targetKey)
        .filter((key) => key !== "matric_number");

      if (plan.options.createMissing) {
        await insertCoreRows(tx, plan.rows, coreKeys, plan.options.overwrite);
      } else {
        await updateCoreRows(tx, plan.rows, coreKeys, plan.options.overwrite);
      }

      for (const entry of plan.mapping) {
        if (entry.targetType !== "field" && entry.targetType !== "new") {
          continue;
        }

        const field = fieldByKey.get(entry.targetKey);
        if (!field) {
          throw new Error(`Field "${entry.targetKey}" was not created.`);
        }

        const values = plan.rows
          .map((row) => {
            const value = row.values.fields[entry.targetKey];
            return value == null || String(value).trim() === ""
              ? null
              : { matric: row.matric, value: String(value) };
          })
          .filter(Boolean);

        await upsertFieldValues(tx, values, field.id, plan.options.overwrite);
      }

      const batch = await tx.studentImportBatch.create({
        data: {
          file_name: plan.fileName,
          created_by_id: userId || null,
          mapping: plan.mapping,
          options: plan.options,
          rows_read: plan.summary.rowsRead,
          rows_valid: plan.summary.rowsValid,
          rows_created: plan.summary.rowsCreated,
          rows_matched: plan.summary.rowsMatched,
          rows_skipped: plan.summary.rowsSkipped,
          cells_filled: plan.summary.cellsFilled,
          cells_skipped: plan.summary.cellsSkipped,
          cells_conflicted: plan.summary.cellsConflicted,
          fields_created: fieldsCreated,
          status: "COMPLETED",
        },
      });

      return {
        batchId: batch.id,
        summary: { ...plan.summary, fieldsCreated },
      };
    },
    { maxWait: 10000, timeout: 120000 },
  );
};

const getFieldRegistry = async () => {
  const totalStudents = await prisma.student.count();
  const customFields = await prisma.studentField.findMany({
    orderBy: [{ display_order: "asc" }, { label: "asc" }],
  });

  const coreCounts = await Promise.all(
    CORE_FIELDS.filter((field) => field.key !== "matric_number").map(
      async (field) => {
        const count = await prisma.student.count({
          where:
            field.data_type === "integer"
              ? { [field.key]: { not: null } }
              : {
                  AND: [
                    { [field.key]: { not: null } },
                    { [field.key]: { not: "" } },
                  ],
                },
        });
        return [field.key, count];
      },
    ),
  );

  const customCounts = await prisma.$queryRawUnsafe(`
    SELECT "field_id", COUNT(*)::int AS count
    FROM "StudentFieldValue"
    WHERE "value" IS NOT NULL AND BTRIM("value") <> ''
    GROUP BY "field_id"
  `);
  const customCountByField = new Map(
    customCounts.map((row) => [row.field_id, row.count]),
  );

  return {
    totalStudents,
    core: CORE_FIELDS.map((field) => ({
      ...field,
      filled:
        field.key === "matric_number"
          ? totalStudents
          : coreCounts.find(([key]) => key === field.key)?.[1] || 0,
    })),
    custom: customFields.map((field) => ({
      ...field,
      filled: customCountByField.get(field.id) || 0,
    })),
  };
};

module.exports = {
  inspectCsv,
  planImport,
  applyImportPlan,
  getFieldRegistry,
  parseCsvBuffer,
  resolveMapping,
};
