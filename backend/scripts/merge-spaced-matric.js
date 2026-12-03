#!/usr/bin/env node
// backend/scripts/merge-spaced-matric.js
//
// Repairs Student rows whose matric number contains whitespace but becomes a
// valid FT/JUPEB/DE number once that whitespace is removed, for example:
//
//   "FT 240504001"  ->  "FT240504001"
//   "FT 240402050"  ->  "FT240402050"
//
// If the corrected matric number already exists (the usual case, because the
// same student was also scanned correctly), the attendance rows are moved onto
// the existing Student and the spaced duplicate is deleted. If no correct row
// exists yet, the Student is renamed and ON UPDATE CASCADE moves the scans.
//
// Two scans that would collide on (event_id, matric_number, scan_type) after
// the merge are reported as conflicts and left untouched for manual review.
//
// Dry run by default. Usage (from backend/):
//
//   node scripts/merge-spaced-matric.js            # report only
//   node scripts/merge-spaced-matric.js --apply    # perform the merges

const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const prisma = require("../prismaClient");

// Same rule as clean-students.js: prefix followed by one or more digits.
const VALID_MATRIC_PATTERN = /^(?:FT|JUPEB|DE)\d+$/i;

const APPLY = process.argv.includes("--apply");
const BATCH_SIZE = 500;

const normalizeMatric = (value) => String(value ?? "").replace(/\s+/g, "");

const findCandidates = async () => {
  const candidates = [];
  let cursor = null;

  while (true) {
    const batch = await prisma.student.findMany({
      select: { matric_number: true },
      orderBy: { matric_number: "asc" },
      take: BATCH_SIZE,
      ...(cursor ? { cursor: { matric_number: cursor }, skip: 1 } : {}),
    });

    if (batch.length === 0) break;

    for (const { matric_number } of batch) {
      const original = String(matric_number);
      const normalized = normalizeMatric(original);

      if (normalized !== original && VALID_MATRIC_PATTERN.test(normalized)) {
        candidates.push({ original, normalized });
      }
    }

    if (batch.length < BATCH_SIZE) break;
    cursor = batch[batch.length - 1].matric_number;
  }

  return candidates;
};

const getScanKeys = (scans) =>
  new Set(scans.map((scan) => `${scan.event_id}:${scan.scan_type}`));

const describeCandidate = async ({ original, normalized }) => {
  const [target, sourceScans] = await Promise.all([
    prisma.student.findUnique({
      where: { matric_number: normalized },
      select: { matric_number: true },
    }),
    prisma.attendanceRecord.findMany({
      where: { matric_number: original },
      select: { event_id: true, scan_type: true },
    }),
  ]);

  let collisionCount = 0;

  if (target) {
    const targetScans = await prisma.attendanceRecord.findMany({
      where: { matric_number: normalized },
      select: { event_id: true, scan_type: true },
    });
    const targetKeys = getScanKeys(targetScans);
    collisionCount = sourceScans.filter((scan) =>
      targetKeys.has(`${scan.event_id}:${scan.scan_type}`),
    ).length;
  }

  return {
    original,
    normalized,
    targetExists: Boolean(target),
    scanCount: sourceScans.length,
    collisionCount,
  };
};

const mergeCandidate = async ({ original, normalized }) =>
  prisma.$transaction(
    async (tx) => {
      const target = await tx.student.findUnique({
        where: { matric_number: normalized },
        select: { matric_number: true },
      });

      const sourceScans = await tx.attendanceRecord.findMany({
        where: { matric_number: original },
        select: { event_id: true, scan_type: true },
      });

      if (target) {
        const targetScans = await tx.attendanceRecord.findMany({
          where: { matric_number: normalized },
          select: { event_id: true, scan_type: true },
        });
        const targetKeys = getScanKeys(targetScans);
        const collisions = sourceScans.filter((scan) =>
          targetKeys.has(`${scan.event_id}:${scan.scan_type}`),
        );

        if (collisions.length > 0) {
          return { status: "conflict", scanCount: sourceScans.length };
        }

        // The target Student already exists, so scans can be repointed first.
        await tx.attendanceRecord.updateMany({
          where: { matric_number: original },
          data: { matric_number: normalized },
        });
        await tx.student.delete({ where: { matric_number: original } });

        return { status: "merged", scanCount: sourceScans.length };
      }

      // No target: rename the Student; the FK has ON UPDATE CASCADE.
      await tx.student.update({
        where: { matric_number: original },
        data: { matric_number: normalized },
      });

      return { status: "renamed", scanCount: sourceScans.length };
    },
    { maxWait: 10_000, timeout: 60_000 },
  );

const main = async () => {
  console.log(
    `Spaced matric repair — pattern ${VALID_MATRIC_PATTERN}`,
  );
  console.log(`Mode: ${APPLY ? "APPLY (changing data)" : "dry run (read only)"}\n`);

  const candidates = await findCandidates();

  if (candidates.length === 0) {
    console.log("No spaced matric numbers need fixing.");
    return;
  }

  const plans = [];

  for (const candidate of candidates) {
    plans.push(await describeCandidate(candidate));
  }

  console.log(`Candidates: ${plans.length}\n`);

  for (const plan of plans) {
    const action = plan.collisionCount
      ? "CONFLICT"
      : plan.targetExists
        ? "merge into existing"
        : "rename";

    console.log(
      `${JSON.stringify(plan.original)} -> ${JSON.stringify(plan.normalized)}`,
    );
    console.log(
      `  scans: ${plan.scanCount}, target exists: ${plan.targetExists}, collisions: ${plan.collisionCount}, action: ${action}`,
    );
  }

  if (!APPLY) {
    console.log("\nDRY RUN — nothing was changed.");
    console.log("Re-run with --apply to perform the repairs.");
    return;
  }

  console.log("\nApplying:");

  let failed = false;

  for (const plan of plans) {
    if (plan.collisionCount > 0) {
      console.log(
        `  SKIPPED ${JSON.stringify(plan.original)} — ${plan.collisionCount} collision(s) need manual review.`,
      );
      failed = true;
      continue;
    }

    const result = await mergeCandidate(plan);
    console.log(
      `  ${result.status.toUpperCase()} ${JSON.stringify(plan.original)} -> ${JSON.stringify(plan.normalized)} (${result.scanCount} scan(s))`,
    );
  }

  if (failed) {
    process.exitCode = 1;
  }
};

main()
  .catch((error) => {
    console.error("\nRepair failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
