// backend/routes/students.js
//
// SUPER_ADMIN-only roster import and attendance-workbook export. Import files
// are CSV only; the workbook export is XLSX because it needs two worksheets.

const express = require("express");
const multer = require("multer");

const { authenticateToken, requireSuperAdmin } = require("../middleware/auth");
const {
  inspectCsv,
  planImport,
  applyImportPlan,
  getFieldRegistry,
} = require("../lib/studentImport");
const {
  buildAttendanceWorkbook,
  getAttendanceExportCounts,
  workbookFileName,
  CRITERIA,
} = require("../lib/studentWorkbook");

const router = express.Router();

// Import files are small spreadsheets, but allow enough room for a full roster
// without letting a mistaken upload exhaust server memory.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

const CSV_MIME_TYPES = new Set([
  "text/csv",
  "text/plain",
  "application/csv",
  "application/vnd.ms-excel",
  "application/octet-stream",
  "application/x-csv",
  "text/comma-separated-values",
  "text/x-csv",
]);

const parseJsonField = (value, fallback, label) => {
  if (value == null || value === "") return fallback;
  if (typeof value === "object") return value;

  try {
    return JSON.parse(value);
  } catch (error) {
    const invalid = new Error(`${label} must be valid JSON.`);
    invalid.statusCode = 400;
    throw invalid;
  }
};

const validateCsvFile = (req, res, next) => {
  upload.single("file")(req, res, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res
          .status(400)
          .json({ error: "The CSV file must be 10 MB or smaller." });
      }

      console.error("CSV upload failed:", error);
      return res.status(400).json({ error: "Could not read the uploaded file." });
    }

    if (!req.file) {
      return res.status(400).json({ error: "Choose a CSV file to import." });
    }

    const fileName = String(req.file.originalname || "");
    const mimeType = String(req.file.mimetype || "").toLowerCase();

    if (!/\.csv$/i.test(fileName)) {
      return res.status(400).json({ error: "Only .csv files are accepted." });
    }

    if (mimeType && !CSV_MIME_TYPES.has(mimeType)) {
      return res
        .status(400)
        .json({ error: "Only CSV files are accepted for roster import." });
    }

    next();
  });
};

const badRequest = (res, message, extra = {}) =>
  res.status(400).json({ error: message, ...extra });

router.use(authenticateToken, requireSuperAdmin);

// GET /api/students/fields
// Core and custom field registry with simple fill counts for the UI.
router.get("/fields", async (req, res) => {
  try {
    const registry = await getFieldRegistry();
    res.json(registry);
  } catch (error) {
    console.error("Failed to load student fields:", error);
    res.status(500).json({ error: "Failed to load student fields." });
  }
});

// POST /api/students/import/inspect
// Reads headers and sample values only. Nothing is written.
router.post("/import/inspect", validateCsvFile, async (req, res) => {
  try {
    const options = parseJsonField(req.body?.options, {}, "options");
    const result = await inspectCsv(req.file.buffer, {
      headerRow: options.headerRow,
      delimiter: options.delimiter,
    });

    if (result.fatal) return badRequest(res, result.message);

    const fields = await getFieldRegistry();

    res.json({
      file: result.file,
      columns: result.columns,
      previewRows: result.previewRows,
      fields,
    });
  } catch (error) {
    console.error("CSV inspect failed:", error);
    res
      .status(error.statusCode || 500)
      .json({ error: error.message || "Could not inspect the CSV file." });
  }
});

// POST /api/students/import/preview
// Full dry run: duplicate checks, normalisation, conflicts, and field creation.
router.post("/import/preview", validateCsvFile, async (req, res) => {
  try {
    const mapping = parseJsonField(req.body?.mapping, null, "mapping");
    const options = parseJsonField(req.body?.options, {}, "options");
    const plan = await planImport({
      buffer: req.file.buffer,
      fileName: req.file.originalname,
      mapping,
      options,
    });

    if (plan.fatal) {
      return badRequest(res, plan.message, {
        errors: plan.errors || [],
        duplicates: plan.duplicates || [],
      });
    }

    res.json({
      summary: plan.summary,
      errors: plan.errors,
      errorCount: plan.errorCount,
      warnings: plan.warnings,
      warningCount: plan.warningCount,
      mapping: plan.mapping,
      newFields: plan.newFields,
      file: plan.parsed,
      options: plan.options,
    });
  } catch (error) {
    console.error("CSV preview failed:", error);
    res
      .status(error.statusCode || 500)
      .json({ error: error.message || "Could not preview the CSV file." });
  }
});

// POST /api/students/import/apply
// Re-validates the same file, then writes core fields and EAV values in one
// transaction and records an import batch summary.
router.post("/import/apply", validateCsvFile, async (req, res) => {
  try {
    const mapping = parseJsonField(req.body?.mapping, null, "mapping");
    const options = parseJsonField(req.body?.options, {}, "options");
    const plan = await planImport({
      buffer: req.file.buffer,
      fileName: req.file.originalname,
      mapping,
      options,
    });

    if (plan.fatal) {
      return badRequest(res, plan.message, {
        errors: plan.errors || [],
        duplicates: plan.duplicates || [],
      });
    }

    if (plan.summary.rowsValid === 0) {
      return badRequest(
        res,
        "No valid rows were found. Nothing was imported.",
        {
          errors: plan.errors,
          errorCount: plan.errorCount,
        },
      );
    }

    const result = await applyImportPlan(plan, { userId: req.user.id });

    res.json({
      message: "Roster import completed.",
      batchId: result.batchId,
      summary: result.summary,
      errors: plan.errors,
      errorCount: plan.errorCount,
      warnings: plan.warnings,
      warningCount: plan.warningCount,
    });
  } catch (error) {
    console.error("CSV apply failed:", error);
    res
      .status(error.statusCode || 500)
      .json({ error: error.message || "Could not import the CSV file." });
  }
});

const readEventId = (req) =>
  typeof req.query.event_id === "string" ? req.query.event_id.trim() : "";

const readCriteria = (req) => {
  const criteria = String(req.query.criteria || "both").toLowerCase();
  return CRITERIA[criteria] ? criteria : null;
};

// GET /api/students/export/preview
router.get("/export/preview", async (req, res) => {
  const eventId = readEventId(req);
  const criteria = readCriteria(req);

  if (!eventId) return badRequest(res, "Select an event.");
  if (!criteria) {
    return badRequest(res, "Criteria must be both, in, or out.");
  }

  try {
    const counts = await getAttendanceExportCounts(eventId, criteria);
    res.json(counts);
  } catch (error) {
    console.error("Workbook preview failed:", error);
    res
      .status(error.statusCode || 500)
      .json({ error: error.message || "Could not count workbook rows." });
  }
});

// GET /api/students/export/workbook
router.get("/export/workbook", async (req, res) => {
  const eventId = readEventId(req);
  const criteria = readCriteria(req);

  if (!eventId) return badRequest(res, "Select an event.");
  if (!criteria) {
    return badRequest(res, "Criteria must be both, in, or out.");
  }

  try {
    const { buffer, event, criteria: resolved } =
      await buildAttendanceWorkbook(eventId, criteria);
    const fileName = workbookFileName(event, resolved);
    const asciiName = fileName
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_");

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    res.setHeader("Content-Length", String(buffer.length));
    res.status(200).send(buffer);
  } catch (error) {
    console.error("Workbook export failed:", error);
    res
      .status(error.statusCode || 500)
      .json({ error: error.message || "Could not generate the workbook." });
  }
});

module.exports = router;
