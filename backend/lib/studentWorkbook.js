// backend/lib/studentWorkbook.js
//
// Per-event attendance workbook. The existing CSV export is a scan log (one row
// per scan); this workbook is one row per student and always has two sheets:
// the students matching the chosen attendance criterion, and the rest of the
// student database.

const ExcelJS = require("exceljs");

const prisma = require("../prismaClient");

const CRITERIA = {
  both: {
    key: "both",
    label: "Signed in & out",
    matchedSheet: "Signed In & Out",
    unmatchedSheet: "Not Signed In & Out",
    filePart: "signed_in_and_out",
  },
  in: {
    key: "in",
    label: "Signed in",
    matchedSheet: "Signed In",
    unmatchedSheet: "Not Signed In",
    filePart: "signed_in",
  },
  out: {
    key: "out",
    label: "Signed out",
    matchedSheet: "Signed Out",
    unmatchedSheet: "Not Signed Out",
    filePart: "signed_out",
  },
};

const CORE_COLUMNS = [
  { key: "matric_number", label: "Matric Number", width: 18 },
  { key: "first_name", label: "First Name", width: 18 },
  { key: "last_name", label: "Last Name", width: 18 },
  { key: "department", label: "Department", width: 26 },
  { key: "level", label: "Level", width: 8 },
  { key: "hostel", label: "Hostel", width: 20 },
];

const ATTENDANCE_COLUMNS = [
  { key: "attendance_status", label: "Attendance", width: 20 },
  { key: "sign_in_at", label: "Sign In At", width: 24 },
  { key: "sign_out_at", label: "Sign Out At", width: 24 },
];

const HEADER_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF0E1210" },
};

const HEADER_FONT = {
  bold: true,
  color: { argb: "FFFFFFFF" },
  name: "Calibri",
  size: 11,
};

const resolveCriteria = (value) =>
  CRITERIA[String(value || "both").toLowerCase()] || CRITERIA.both;

const matchesCriteria = (attendance, criteria) => {
  if (!attendance) return false;
  if (criteria === "in") return Boolean(attendance.signIn);
  if (criteria === "out") return Boolean(attendance.signOut);
  return Boolean(attendance.signIn && attendance.signOut);
};

const attendanceLabel = (attendance) => {
  if (!attendance?.signIn && !attendance?.signOut) return "No attendance";
  if (attendance.signIn && attendance.signOut) return "Signed in & out";
  if (attendance.signOut) return "Signed out";
  return "Signed in";
};

const iso = (value) => {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
};

const loadAttendance = async (eventId) => {
  const records = await prisma.attendanceRecord.findMany({
    where: { event_id: eventId },
    select: {
      matric_number: true,
      scan_type: true,
      scanned_at: true,
    },
  });

  const attendance = new Map();

  for (const record of records) {
    if (!attendance.has(record.matric_number)) {
      attendance.set(record.matric_number, {
        signIn: null,
        signOut: null,
      });
    }

    const entry = attendance.get(record.matric_number);

    if (record.scan_type === "SIGN_IN") entry.signIn = record.scanned_at;
    if (record.scan_type === "SIGN_OUT") entry.signOut = record.scanned_at;
  }

  return attendance;
};

const loadCustomFields = async () => {
  const fields = await prisma.studentField.findMany({
    orderBy: [{ display_order: "asc" }, { label: "asc" }],
  });

  if (fields.length === 0) return { fields, values: new Map() };

  const rows = await prisma.studentFieldValue.findMany({
    where: { field_id: { in: fields.map((field) => field.id) } },
    select: { student_id: true, field_id: true, value: true },
  });

  const values = new Map();

  for (const row of rows) {
    if (!values.has(row.student_id)) values.set(row.student_id, new Map());
    values.get(row.student_id).set(row.field_id, row.value || "");
  }

  return { fields, values };
};

const styleSheet = (worksheet, columnCount, rowCount) => {
  const header = worksheet.getRow(1);
  header.height = 24;
  header.font = HEADER_FONT;
  header.fill = HEADER_FILL;
  header.alignment = { vertical: "middle" };
  header.eachCell((cell) => {
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFD8D5CE" } },
    };
  });

  worksheet.views = [{ state: "frozen", ySplit: 1 }];
  worksheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, rowCount + 1), column: columnCount },
  };
  worksheet.properties.defaultRowHeight = 18;
};

const addStudentsSheet = (workbook, name, students, columns, attendance, custom) => {
  const worksheet = workbook.addWorksheet(name, {
    properties: { defaultRowHeight: 18 },
  });

  worksheet.addRow(columns.map((column) => column.label));

  columns.forEach((column, index) => {
    worksheet.getColumn(index + 1).width = column.width;
  });

  for (const student of students) {
    const record = attendance.get(student.matric_number);
    const values = [
      student.matric_number,
      student.first_name || "",
      student.last_name || "",
      student.department || "",
      student.level ?? "",
      student.hostel || "",
      attendanceLabel(record),
      iso(record?.signIn),
      iso(record?.signOut),
    ];

    for (const field of custom.fields) {
      values.push(custom.values.get(student.matric_number)?.get(field.id) || "");
    }

    const row = worksheet.addRow(values);
    row.alignment = { vertical: "top" };
  }

  styleSheet(worksheet, columns.length, students.length);

  return worksheet;
};

const buildAttendanceWorkbook = async (eventId, criteriaValue) => {
  const criteria = resolveCriteria(criteriaValue);

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, name: true, date: true },
  });

  if (!event) {
    const error = new Error("Event not found.");
    error.statusCode = 404;
    throw error;
  }

  const [students, attendance, custom] = await Promise.all([
    prisma.student.findMany({
      orderBy: { matric_number: "asc" },
      select: {
        matric_number: true,
        first_name: true,
        last_name: true,
        department: true,
        level: true,
        hostel: true,
      },
    }),
    loadAttendance(eventId),
    loadCustomFields(),
  ]);

  const matched = [];
  const unmatched = [];

  for (const student of students) {
    if (matchesCriteria(attendance.get(student.matric_number), criteria.key)) {
      matched.push(student);
    } else {
      unmatched.push(student);
    }
  }

  const columns = [
    ...CORE_COLUMNS,
    ...ATTENDANCE_COLUMNS,
    ...custom.fields.map((field) => ({
      key: field.key,
      label: field.label,
      width: Math.min(40, Math.max(14, field.label.length + 4)),
    })),
  ];

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Chapel of Praise Attendance";
  workbook.created = new Date();
  workbook.title = `${event.name} — ${criteria.label}`;
  workbook.subject = "Attendance workbook";

  addStudentsSheet(
    workbook,
    criteria.matchedSheet,
    matched,
    columns,
    attendance,
    custom,
  );
  addStudentsSheet(
    workbook,
    criteria.unmatchedSheet,
    unmatched,
    columns,
    attendance,
    custom,
  );

  const buffer = await workbook.xlsx.writeBuffer();

  return {
    buffer: Buffer.from(buffer),
    criteria,
    event,
    counts: {
      totalStudents: students.length,
      matched: matched.length,
      unmatched: unmatched.length,
    },
  };
};

const getAttendanceExportCounts = async (eventId, criteriaValue) => {
  const criteria = resolveCriteria(criteriaValue);

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, name: true, date: true },
  });

  if (!event) {
    const error = new Error("Event not found.");
    error.statusCode = 404;
    throw error;
  }

  const [totalStudents, attendance] = await Promise.all([
    prisma.student.count(),
    loadAttendance(eventId),
  ]);

  let matched = 0;

  for (const entry of attendance.values()) {
    if (matchesCriteria(entry, criteria.key)) matched += 1;
  }

  return {
    event,
    criteria: criteria.key,
    criteriaLabel: criteria.label,
    totalStudents,
    matched,
    unmatched: Math.max(0, totalStudents - matched),
  };
};

const safeFilePart = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 60) || "event";

const workbookFileName = (event, criteria) => {
  const date = event.date ? new Date(event.date) : new Date();
  const stamp = Number.isNaN(date.getTime())
    ? ""
    : date.toISOString().slice(0, 10);
  return `attendance_${safeFilePart(event.name)}_${criteria.filePart}${stamp ? `_${stamp}` : ""}.xlsx`;
};

module.exports = {
  CRITERIA,
  resolveCriteria,
  buildAttendanceWorkbook,
  getAttendanceExportCounts,
  workbookFileName,
};
