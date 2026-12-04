// backend/lib/studentFields.js
//
// Shared definitions for the dynamic Student fields. The core columns stay
// on the Student table; everything else is described here and stored in
// StudentField / StudentFieldValue.

const CORE_FIELDS = [
  {
    key: "matric_number",
    label: "Matric Number",
    data_type: "text",
    required: true,
  },
  { key: "first_name", label: "First Name", data_type: "text" },
  { key: "last_name", label: "Last Name", data_type: "text" },
  { key: "department", label: "Department", data_type: "text" },
  { key: "level", label: "Level", data_type: "integer" },
  { key: "hostel", label: "Hostel", data_type: "text" },
];

const CORE_KEYS = new Set(CORE_FIELDS.map((field) => field.key));

// Compact aliases (letters/digits only, lowercase) are used so "Matric No.",
// "MATRIC NUMBER" and "matric_number" all resolve to the same target.
const HEADER_ALIASES = new Map([
  ["matricnumber", "matric_number"],
  ["matricno", "matric_number"],
  ["matric", "matric_number"],
  ["matriculationnumber", "matric_number"],
  ["matriculationno", "matric_number"],
  ["regnumber", "matric_number"],
  ["regno", "matric_number"],
  ["registrationnumber", "matric_number"],
  ["registrationno", "matric_number"],
  ["studentid", "matric_number"],
  ["studentnumber", "matric_number"],
  ["idnumber", "matric_number"],
  ["matno", "matric_number"],
  ["firstname", "first_name"],
  ["givenname", "first_name"],
  ["forename", "first_name"],
  ["first", "first_name"],
  ["lastname", "last_name"],
  ["surname", "last_name"],
  ["familyname", "last_name"],
  ["last", "last_name"],
  ["department", "department"],
  ["dept", "department"],
  ["academicdepartment", "department"],
  ["level", "level"],
  ["studylevel", "level"],
  ["yearofstudy", "level"],
  ["class", "level"],
  ["hostel", "hostel"],
  ["hostelname", "hostel"],
  ["hostelofresidence", "hostel"],
  ["residence", "hostel"],
  ["residencehall", "hostel"],
  ["hall", "hostel"],
  ["hallofresidence", "hostel"],
]);

const PROGRAMME_HEADERS = new Set([
  "programme",
  "program",
  "entrymode",
  "modeofentry",
  "programmetype",
  "programtype",
  "admissiontype",
  "admissionmode",
]);

const RESERVED_KEYS = new Set([
  ...CORE_KEYS,
  "id",
  "created_at",
  "updated_at",
  "attendance_records",
  "field_values",
]);

const MAX_CELL_LENGTH = 5000;

const asText = (value) => (value == null ? "" : String(value));

const cleanCell = (value) => asText(value).trim();

const isBlank = (value) => cleanCell(value) === "";

const compactHeader = (value) =>
  asText(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const headerToKey = (value, index = 0) => {
  let key = asText(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");

  if (!key) key = `column_${index + 1}`;
  if (key.length > 64) key = key.slice(0, 64).replace(/_+$/g, "");
  if (RESERVED_KEYS.has(key)) key = `field_${key}`;

  return key;
};

const normalizeProgrammeValue = (value) => {
  const raw = cleanCell(value)
    .toUpperCase()
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!raw) return "";
  if (raw === "DE" || raw === "D E" || raw.includes("DIRECT ENTRY")) {
    return "DE";
  }
  if (raw.includes("JUPEB") || raw.includes("JUPEP")) return "JUPEB";
  if (raw === "FT" || raw.includes("FULL TIME")) return "FT";

  return "";
};

const normalizeMatric = (value, programmeValue = "") => {
  const matric = cleanCell(value).toUpperCase().replace(/\s+/g, "");

  if (!matric) {
    return { ok: false, reason: "Matric number is empty." };
  }

  const explicit = matric.match(/^(FT|JUPEB|DE)(\d+)$/);

  if (explicit) {
    const explicitPrefix = explicit[1];
    const programme = normalizeProgrammeValue(programmeValue);

    return {
      ok: true,
      matric,
      inferred: false,
      digits: explicit[2],
      programme: explicitPrefix,
      programmeExplicit: Boolean(programme),
      conflict:
        Boolean(programme) &&
        programme !== explicitPrefix &&
        (programme === "JUPEB" || programme === "DE"),
    };
  }

  if (/^\d+$/.test(matric)) {
    const programme = normalizeProgrammeValue(programmeValue);
    const prefix = programme || "FT";

    return {
      ok: true,
      matric: `${prefix}${matric}`,
      inferred: true,
      digits: matric,
      programme: prefix,
      programmeExplicit: Boolean(programme),
      conflict: false,
    };
  }

  return {
    ok: false,
    reason:
      "Expected FT/JUPEB/DE followed by digits, or digits only for an FT/JUPEB/DE student.",
  };
};

const parseLevel = (value) => {
  const text = cleanCell(value);
  if (!text) return { ok: true, value: null };

  const match = text.match(/^(?:level\s*)?(\d{1,3})\s*(?:l|level)?$/i);
  if (!match) {
    return { ok: false, reason: `"${text}" is not a whole-number level.` };
  }

  const level = Number(match[1]);
  if (!Number.isInteger(level) || level < 0) {
    return { ok: false, reason: `"${text}" is not a valid level.` };
  }

  return { ok: true, value: level };
};

const suggestTargetForHeader = (header, customFields, index = 0) => {
  const compact = compactHeader(header);
  let coreKey = HEADER_ALIASES.get(compact);

  // Combined headers such as "Department/Programme" are common in exported
  // academic records. Treat them as the core Department column; the import
  // planner also reads that column when inferring a JUPEB/DE/FT prefix.
  if (!coreKey && (compact.startsWith("department") || compact.startsWith("dept"))) {
    coreKey = "department";
  }

  if (coreKey) {
    const field = CORE_FIELDS.find((candidate) => candidate.key === coreKey);
    return {
      kind: "core",
      key: coreKey,
      label: field?.label || header,
    };
  }

  const matchingField = compact
    ? customFields.find(
        (field) =>
          field.key === headerToKey(header, index) ||
          compactHeader(field.label) === compact,
      )
    : null;

  if (matchingField) {
    return {
      kind: "field",
      key: matchingField.key,
      label: matchingField.label,
    };
  }

  if (!compact) {
    return { kind: "skip", key: null, label: "" };
  }

  return {
    kind: "new",
    key: headerToKey(header, index),
    label: cleanCell(header),
  };
};

const programmeHeaderScore = (compact) => {
  if (
    compact.includes("entrymode") ||
    compact.includes("modeofentry") ||
    compact.includes("admissiontype") ||
    compact.includes("admissionmode") ||
    compact.includes("programmetype") ||
    compact.includes("programtype")
  ) {
    return 3;
  }
  if (compact === "programme" || compact === "program") return 2;
  if (compact.includes("programme") || compact.includes("program")) return 1;
  return 0;
};

const programmeHeaderIndices = (headers) =>
  headers
    .map((header, index) => ({
      index,
      score: programmeHeaderScore(compactHeader(header)),
    }))
    .filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((candidate) => candidate.index);

const programmeHeaderIndex = (headers) => {
  const [index] = programmeHeaderIndices(headers);
  return index === undefined ? null : index;
};

const departmentHeaderIndex = (headers) => {
  const index = headers.findIndex((header) => {
    const compact = compactHeader(header);
    return (
      compact === "department" ||
      compact === "dept" ||
      compact.startsWith("department") ||
      compact.startsWith("dept")
    );
  });
  return index === -1 ? null : index;
};

module.exports = {
  CORE_FIELDS,
  CORE_KEYS,
  MAX_CELL_LENGTH,
  cleanCell,
  isBlank,
  compactHeader,
  headerToKey,
  normalizeProgrammeValue,
  normalizeMatric,
  parseLevel,
  suggestTargetForHeader,
  programmeHeaderIndex,
  programmeHeaderIndices,
  departmentHeaderIndex,
};
