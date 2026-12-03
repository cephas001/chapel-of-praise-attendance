#!/usr/bin/env node
// backend/scripts/clean-students.js
//
// Removes Student rows whose matric number does not match one of the expected
// prefixes followed only by digits:
//
//   FT<digits>     e.g. FT220202006
//   JUPEB<digits>  e.g. JUPEB22020202
//   DE<digits>     e.g. DE22388900
//
// Comparison is case-insensitive and ignores leading/trailing whitespace.
// The stored value is not rewritten, only the comparison is trimmed.
//
// SAFETY: this is a dry run by default. Nothing is deleted until --apply is
// passed. AttendanceRecord.student has no onDelete rule, so Postgres defaults
// to RESTRICT: a Student with scans cannot be deleted. The script reports that
// conflict and offers two explicit ways forward:
//
//   --apply --cascade      delete the linked attendance records too
//   --apply --skip-linked  keep linked students (and their scans), delete the rest
//
// Usage (run from the backend/ directory so dotenv finds backend/.env):
//
//   node scripts/clean-students.js                          # report only
//   node scripts/clean-students.js --export                 # write invalid-students.csv
//   node scripts/clean-students.js --export review.csv      # write to a chosen path
//   node scripts/clean-students.js --apply --skip-linked    # delete only unlinked rows
//   node scripts/clean-students.js --apply --cascade        # delete rows and their scans
//
// (`npm run students:clean` also works for the no-argument dry run, but some npm
// versions intercept `--flag` arguments, so use node directly for the modes.)
//
// --export can be combined with any mode and runs before deletion.
// Prefer a database backup before running with --apply.

const fs = require("fs");
const path = require("path");

// Load backend/.env explicitly so the script works regardless of the current
// working directory, before prismaClient.js runs its own dotenv.config().
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const prisma = require("../prismaClient");

// Current rule: prefix followed by one or more digits.
// To enforce the exact lengths from the examples instead, use:
//   /^(?:FT\d{9}|JUPEB\d{8}|DE\d{8})$/i
const VALID_MATRIC_PATTERN = /^(?:FT|JUPEB|DE)\d+$/i;

const args = new Set(process.argv.slice(2));
const APPLY = args.has("--apply");
const CASCADE = args.has("--cascade");
const SKIP_LINKED = args.has("--skip-linked");

// --export may be a bare flag (default file name) or take a path.
const getArgValue = (flag) => {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;

  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : true;
};

const EXPORT = getArgValue("--export");

const BATCH_SIZE = 500;
const SAMPLE_SIZE = 20;

const normalizeMatric = (value) => String(value ?? "").trim();
const isValidMatric = (value) =>
  VALID_MATRIC_PATTERN.test(normalizeMatric(value));

const chunk = (items, size) => {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
};

// Walk the table with a cursor so a large Student table is never loaded at once.
const findInvalidMatricNumbers = async () => {
  const invalid = [];
  let total = 0;
  let cursor = null;

  while (true) {
    const batch = await prisma.student.findMany({
      select: { matric_number: true },
      orderBy: { matric_number: "asc" },
      take: BATCH_SIZE,
      ...(cursor ? { cursor: { matric_number: cursor }, skip: 1 } : {}),
    });

    if (batch.length === 0) break;

    total += batch.length;

    for (const student of batch) {
      if (!isValidMatric(student.matric_number)) {
        invalid.push(student.matric_number);
      }
    }

    if (batch.length < BATCH_SIZE) break;
    cursor = batch[batch.length - 1].matric_number;
  }

  return { total, invalid };
};

// One pass over the invalid matric numbers. Returns how many scans are linked
// in total and how many each matric number owns.
const findLinkedAttendance = async (matricNumbers) => {
  const scanCountByMatric = new Map();
  let scanCount = 0;

  for (const ids of chunk(matricNumbers, BATCH_SIZE)) {
    const grouped = await prisma.attendanceRecord.groupBy({
      by: ["matric_number"],
      where: { matric_number: { in: ids } },
      _count: { _all: true },
    });

    for (const row of grouped) {
      scanCountByMatric.set(row.matric_number, row._count._all);
      scanCount += row._count._all;
    }
  }

  return { scanCountByMatric, scanCount };
};

// Review file only: one row per invalid matric number with its scan count.
// Values starting with a spreadsheet formula character are prefixed with an
// apostrophe so Excel/Sheets does not evaluate junk data when you open it.
const escapeCsv = (value) => {
  let text = String(value ?? "");

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
};

const writeInvalidCsv = async (invalid, scanCountByMatric, target) => {
  const lines = ["matric_number,linked_attendance_records"];

  for (const matric of invalid) {
    lines.push(
      [escapeCsv(matric), scanCountByMatric.get(matric) ?? 0].join(","),
    );
  }

  await fs.promises.writeFile(target, `${lines.join("\n")}\n`, "utf8");
};

// One transaction keeps the student/attendance deletes all-or-nothing. The
// timeout is deliberately generous because a large cleanup is many statements.
const deleteStudents = async (matricNumbers) => {
  await prisma.$transaction(
    async (tx) => {
      for (const ids of chunk(matricNumbers, BATCH_SIZE)) {
        if (CASCADE) {
          await tx.attendanceRecord.deleteMany({
            where: { matric_number: { in: ids } },
          });
        }

        await tx.student.deleteMany({
          where: { matric_number: { in: ids } },
        });
      }
    },
    { maxWait: 10_000, timeout: 10 * 60 * 1000 },
  );
};

const main = async () => {
  console.log(`Student matric audit — pattern ${VALID_MATRIC_PATTERN}`);
  console.log(`Mode: ${APPLY ? "APPLY (deleting)" : "dry run (read only)"}\n`);

  const { total, invalid } = await findInvalidMatricNumbers();

  console.log(`Scanned:  ${total} student row(s)`);
  console.log(`Valid:    ${total - invalid.length}`);
  console.log(`Invalid:  ${invalid.length}`);

  if (invalid.length === 0) {
    console.log("\nNothing to delete.");
    return;
  }

  console.log(`\nSample invalid matric numbers (up to ${SAMPLE_SIZE}):`);
  for (const matric of invalid.slice(0, SAMPLE_SIZE)) {
    console.log(`  ${JSON.stringify(matric)}`);
  }

  const { scanCountByMatric, scanCount } =
    await findLinkedAttendance(invalid);

  console.log(
    `\nInvalid students with linked scans: ${scanCountByMatric.size}`,
  );
  console.log(`Linked attendance records:          ${scanCount}`);

  if (EXPORT) {
    const target = path.resolve(
      process.cwd(),
      EXPORT === true ? "invalid-students.csv" : EXPORT,
    );
    await writeInvalidCsv(invalid, scanCountByMatric, target);
    console.log(`\nFull invalid list written to: ${target}`);
  }

  if (!APPLY) {
    console.log("\nDRY RUN — nothing was deleted.");
    if (scanCount > 0) {
      console.log(
        "Re-run with --apply --skip-linked to delete only unlinked students,",
      );
      console.log(
        "or --apply --cascade to delete invalid students and their scans.",
      );
    } else {
      console.log("Re-run with --apply to delete the invalid students.");
    }
    return;
  }

  if (!CASCADE && !SKIP_LINKED && scanCountByMatric.size > 0) {
    console.error(
      "\nRefusing to delete: some invalid students still have linked scans and",
    );
    console.error(
      "the Student relation is RESTRICT, so the database would reject them.",
    );
    console.error(
      `Choose --apply --skip-linked to keep those ${scanCountByMatric.size} student(s),`,
    );
    console.error(
      `or --apply --cascade to delete them and their ${scanCount} attendance record(s).`,
    );
    process.exitCode = 1;
    return;
  }

  let studentsToDelete;

  if (CASCADE) {
    studentsToDelete = invalid;
  } else if (SKIP_LINKED) {
    studentsToDelete = invalid.filter(
      (matric) => !scanCountByMatric.has(matric),
    );
  } else {
    // No conflict: everything can be deleted. Otherwise the guard above
    // already returned.
    studentsToDelete = scanCountByMatric.size === 0 ? invalid : [];
  }

  const skipped = invalid.length - studentsToDelete.length;

  if (studentsToDelete.length === 0) {
    console.log("\nNothing to delete with the selected mode.");
    return;
  }

  await deleteStudents(studentsToDelete);

  console.log(`\nDeleted ${studentsToDelete.length} student row(s).`);
  if (CASCADE) {
    console.log(`Deleted ${scanCount} linked attendance record(s).`);
  }
  if (skipped > 0) {
    console.log(
      `Kept ${skipped} invalid student(s) that still have attendance history.`,
    );
  }
};

main()
  .catch((error) => {
    console.error("\nCleanup failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
