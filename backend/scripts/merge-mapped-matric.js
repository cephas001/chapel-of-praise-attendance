#!/usr/bin/env node
// backend/scripts/merge-mapped-matric.js
//
// Repairs invalid Student rows whose trailing digits match an existing valid
// FT/JUPEB/DE student. These are mostly barcodes or manual entries that lost or
// mangled the prefix, for example:
//
//   220202006       -> FT220202006
//   T230304001      -> FT230304001
//   CT250401350     -> FT250401350
//
// Unique attendance is moved onto the correct student. If the correct student
// already has a scan for the same (event_id, scan_type), the source scan is an
// exact duplicate and is dropped. The source Student is then deleted.
//
// Safety:
//   - Only rows that fail the valid pattern are considered.
//   - A mapping is used only when exactly one of FT/JUPEB/DE + digits exists.
//   - Trailing digit runs shorter than 5 are ignored (avoids e.g. ">A?3" -> FT3).
//   - Ambiguous mappings and junk rows are left for clean-students.js.
//   - Dry run by default; --apply is required to change data.
//
// Usage (from backend/):
//
//   node scripts/merge-mapped-matric.js            # report only
//   node scripts/merge-mapped-matric.js --apply    # perform the merges

const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const prisma = require("../prismaClient");

const VALID_MATRIC_PATTERN = /^(?:FT|JUPEB|DE)\d+$/i;
const TARGET_PREFIXES = ["FT", "JUPEB", "DE"];
const MIN_TRAILING_DIGITS = 5;
const BATCH_SIZE = 500;

const APPLY = process.argv.includes("--apply");

const normalizeMatric = (value) => String(value ?? "").trim();
const isValidMatric = (value) =>
  VALID_MATRIC_PATTERN.test(normalizeMatric(value));

const trailingDigits = (value) => {
  const match = String(value ?? "").match(/(\d+)$/);
  return match ? match[1] : null;
};

const findStudents = async () => {
  const all = [];
  let cursor = null;

  while (true) {
    const batch = await prisma.student.findMany({
      select: { matric_number: true },
      orderBy: { matric_number: "asc" },
      take: BATCH_SIZE,
      ...(cursor ? { cursor: { matric_number: cursor }, skip: 1 } : {}),
    });

    if (batch.length === 0) break;

    all.push(...batch.map((student) => student.matric_number));

    if (batch.length < BATCH_SIZE) break;
    cursor = batch[batch.length - 1].matric_number;
  }

  return all;
};

const findCandidates = (allMatrics) => {
  const existing = new Set(allMatrics);
  const invalid = allMatrics.filter((matric) => !isValidMatric(matric));

  const candidates = [];
  const ambiguous = [];
  const tooShort = [];
  let unmapped = 0;

  for (const source of invalid) {
    const digits = trailingDigits(source);

    if (!digits) {
      unmapped += 1;
      continue;
    }

    const matches = TARGET_PREFIXES.map((prefix) => `${prefix}${digits}`).filter(
      (target) => existing.has(target),
    );

    if (matches.length === 0) {
      unmapped += 1;
      continue;
    }

    if (matches.length > 1) {
      ambiguous.push({ source, targets: matches });
      continue;
    }

    if (digits.length < MIN_TRAILING_DIGITS) {
      tooShort.push({ source, target: matches[0] });
      continue;
    }

    candidates.push({ source, target: matches[0] });
  }

  return { invalid, candidates, ambiguous, tooShort, unmapped };
};

const planCandidate = async ({ source, target }) => {
  const [sourceScans, targetScans] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where: { matric_number: source },
      select: { id: true, event_id: true, scan_type: true },
    }),
    prisma.attendanceRecord.findMany({
      where: { matric_number: target },
      select: { event_id: true, scan_type: true },
    }),
  ]);

  const targetKeys = new Set(
    targetScans.map((scan) => `${scan.event_id}:${scan.scan_type}`),
  );

  const duplicates = sourceScans.filter((scan) =>
    targetKeys.has(`${scan.event_id}:${scan.scan_type}`),
  );

  return {
    source,
    target,
    scanCount: sourceScans.length,
    duplicateCount: duplicates.length,
    movedCount: sourceScans.length - duplicates.length,
  };
};

const mergeCandidate = async ({ source, target }) => {
  return prisma.$transaction(
    async (tx) => {
      const [sourceScans, targetScans] = await Promise.all([
        tx.attendanceRecord.findMany({
          where: { matric_number: source },
          select: { id: true, event_id: true, scan_type: true },
        }),
        tx.attendanceRecord.findMany({
          where: { matric_number: target },
          select: { event_id: true, scan_type: true },
        }),
      ]);

      const targetKeys = new Set(
        targetScans.map((scan) => `${scan.event_id}:${scan.scan_type}`),
      );

      const duplicateIds = sourceScans
        .filter((scan) => targetKeys.has(`${scan.event_id}:${scan.scan_type}`))
        .map((scan) => scan.id);

      const moveIds = sourceScans
        .filter((scan) => !targetKeys.has(`${scan.event_id}:${scan.scan_type}`))
        .map((scan) => scan.id);

      if (duplicateIds.length > 0) {
        await tx.attendanceRecord.deleteMany({
          where: { id: { in: duplicateIds } },
        });
      }

      if (moveIds.length > 0) {
        await tx.attendanceRecord.updateMany({
          where: { id: { in: moveIds } },
          data: { matric_number: target },
        });
      }

      await tx.student.delete({ where: { matric_number: source } });

      return {
        moved: moveIds.length,
        dropped: duplicateIds.length,
      };
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
};

const main = async () => {
  console.log(`Mapped matric repair — pattern ${VALID_MATRIC_PATTERN}`);
  console.log(`Mode: ${APPLY ? "APPLY (changing data)" : "dry run (read only)"}\n`);

  const allMatrics = await findStudents();
  const { invalid, candidates, ambiguous, tooShort, unmapped } =
    findCandidates(allMatrics);

  console.log(`Students:                    ${allMatrics.length}`);
  console.log(`Invalid:                     ${invalid.length}`);
  console.log(`Mapped candidates:           ${candidates.length}`);
  console.log(`Ambiguous (skipped):         ${ambiguous.length}`);
  console.log(`Too-short digits (skipped):  ${tooShort.length}`);
  console.log(`Unmapped junk (left alone):  ${unmapped}`);

  const plans = [];
  for (const candidate of candidates) {
    plans.push(await planCandidate(candidate));
  }

  const totalScans = plans.reduce((sum, plan) => sum + plan.scanCount, 0);
  const totalMoved = plans.reduce((sum, plan) => sum + plan.movedCount, 0);
  const totalDropped = plans.reduce((sum, plan) => sum + plan.duplicateCount, 0);

  console.log(
    `\nPlanned: ${plans.length} row(s), ${totalScans} scan(s) — ${totalMoved} moved, ${totalDropped} exact duplicate(s) dropped.`,
  );

  if (ambiguous.length > 0) {
    console.log("\nAmbiguous mappings (will be left to the cleanup script):");
    for (const row of ambiguous) {
      console.log(`  ${JSON.stringify(row.source)} -> ${row.targets.join(" | ")}`);
    }
  }

  if (tooShort.length > 0) {
    console.log("\nToo-short mappings (treated as junk):");
    for (const row of tooShort) {
      console.log(`  ${JSON.stringify(row.source)} -> ${row.target}`);
    }
  }

  if (!APPLY) {
    console.log("\nDRY RUN — nothing was changed.");
    console.log("Re-run with --apply to perform the merges.");
    return;
  }

  console.log("\nApplying:");

  let merged = 0;
  let moved = 0;
  let dropped = 0;

  for (const plan of plans) {
    const result = await mergeCandidate(plan);
    merged += 1;
    moved += result.moved;
    dropped += result.dropped;

    console.log(
      `  ${JSON.stringify(plan.source)} -> ${plan.target} (moved ${result.moved}, dropped ${result.dropped})`,
    );
  }

  console.log(
    `\nMerged ${merged} student row(s); moved ${moved} scan(s); dropped ${dropped} exact duplicate(s).`,
  );
};

main()
  .catch((error) => {
    console.error("\nRepair failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
