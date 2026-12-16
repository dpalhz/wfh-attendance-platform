import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(
  new URL("../../apps/auth-service/package.json", import.meta.url),
);
const { hash } = require("@node-rs/argon2");

const encryptionKey = Buffer.from(
  required("EMPLOYEE_EMAIL_ENCRYPTION_KEY"),
  "hex",
);
const blindIndexKey = Buffer.from(
  required("EMPLOYEE_EMAIL_BLIND_INDEX_KEY"),
  "hex",
);
const demoPassword = process.env.DEMO_PASSWORD || "Demo@123456";
const demoDate = process.env.DEMO_DATE || new Date().toISOString().slice(0, 10);
const target = process.argv[2] || "all";

if (encryptionKey.length !== 32 || blindIndexKey.length !== 32) {
  throw new Error("Employee email keys must be 32-byte hex values.");
}
if (encryptionKey.equals(blindIndexKey)) {
  throw new Error("Employee email keys must be different.");
}

const employees = [
  ["1001", "Alya Pratama", "alya.pratama@example.test", "alya.pratama"],
  ["1002", "Bagas Santoso", "bagas.santoso@example.test", "bagas.santoso"],
  ["1003", "Citra Lestari", "citra.lestari@example.test", "citra.lestari"],
  ["1004", "Dimas Wijaya", "dimas.wijaya@example.test", "dimas.wijaya"],
  ["1005", "Eka Permata", "eka.permata@example.test", "eka.permata"],
  ["1006", "Farhan Hadi", "farhan.hadi@example.test", "farhan.hadi"],
];
const adminId = "00000000-0000-4000-8000-000000000001";
const id = (index) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;
const binary = (value) => `X'${value.toString("hex")}'`;

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} before running the demo seeder.`);
  return value;
}

function encryptEmail(employeeId, email) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
  cipher.setAAD(Buffer.from(employeeId));
  const ciphertext = Buffer.concat([cipher.update(email), cipher.final()]);
  return Buffer.concat([
    Buffer.from([1]),
    nonce,
    cipher.getAuthTag(),
    ciphertext,
  ]);
}

function dateFromOffset(offset) {
  const date = new Date(`${demoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

function isWeekday(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day > 0 && day < 6;
}

const passwordHash = await hash(demoPassword);
const employeeRows = employees.map(([, name, email], index) => ({
  id: id(index + 10),
  name,
  email,
  emailEncrypted: encryptEmail(id(index + 10), email),
  emailBlindIndex: createHmac("sha256", blindIndexKey).update(email).digest(),
  userId: id(index + 20),
  operationId: id(index + 30),
}));

const out = [];
out.push("SET FOREIGN_KEY_CHECKS = 0;");
out.push("START TRANSACTION;");
for (const employee of employeeRows) {
  if (target === "attendance" || target === "all") {
    out.push(
      `DELETE FROM attendance_checkpoints WHERE employee_id = ${sql(employee.id)};`,
    );
    out.push(
      `DELETE FROM attendances WHERE employee_id = ${sql(employee.id)};`,
    );
  }
  if (target === "employee" || target === "all") {
    out.push(`DELETE FROM employees WHERE id = ${sql(employee.id)};`);
  }
  if (target === "auth" || target === "all") {
    out.push(
      `DELETE FROM employee_account_provisionings WHERE employee_id = ${sql(employee.id)};`,
    );
    out.push(`DELETE FROM users WHERE employee_id = ${sql(employee.id)};`);
  }
}
for (const employee of employeeRows) {
  if (target === "employee" || target === "all") {
    out.push(
      `INSERT INTO employees (id, employee_number, full_name, email_encrypted, email_blind_index, status, lifecycle_state, activated_at, created_by, updated_by) VALUES (${sql(employee.id)}, ${sql(employees.find((row) => row[2] === employee.email)[0])}, ${sql(employee.name)}, ${binary(employee.emailEncrypted)}, ${binary(employee.emailBlindIndex)}, 'ACTIVE', 'READY', '2026-01-01 00:00:00.000000', ${sql(adminId)}, ${sql(adminId)});`,
    );
  }
  if (target === "auth" || target === "all") {
    out.push(
      `INSERT INTO users (id, employee_id, username, password_hash, role, status, must_change_password, created_by, updated_by) VALUES (${sql(employee.userId)}, ${sql(employee.id)}, ${sql(employees.find((row) => row[2] === employee.email)[3])}, ${sql(passwordHash)}, 'EMPLOYEE', 'ACTIVE', 0, ${sql(adminId)}, ${sql(adminId)});`,
    );
    out.push(
      `INSERT INTO employee_account_provisionings (operation_id, employee_id, user_id, created_by, updated_by) VALUES (${sql(employee.operationId)}, ${sql(employee.id)}, ${sql(employee.userId)}, ${sql(adminId)}, ${sql(adminId)});`,
    );
  }
}

let attendanceIndex = 100;
for (
  let offset = 12;
  (target === "attendance" || target === "all") && offset >= 0;
  offset -= 1
) {
  const date = dateFromOffset(offset);
  if (!isWeekday(date)) continue;
  for (
    let employeeIndex = 0;
    employeeIndex < employeeRows.length;
    employeeIndex += 1
  ) {
    const employee = employeeRows[employeeIndex];
    const attendanceId = id(attendanceIndex++);
    const checkInId = id(attendanceIndex++);
    const checkOutId = id(attendanceIndex++);
    // Timestamps are stored in UTC; these values display as Asia/Jakarta local time.
    const checkIn =
      employeeIndex === 1
        ? "02:12:00"
        : employeeIndex === 3
          ? null
          : "01:00:00";
    const checkOut =
      employeeIndex === 2
        ? null
        : employeeIndex === 3
          ? "10:05:00"
          : "10:00:00";
    if (!checkIn && !checkOut) continue;
    const checkInAt = checkIn ? `${date} ${checkIn}.000000` : null;
    const checkOutAt = checkOut ? `${date} ${checkOut}.000000` : null;
    out.push(
      `INSERT INTO attendances (id, employee_id, attendance_date, check_in_at, check_out_at, created_by, updated_by) VALUES (${sql(attendanceId)}, ${sql(employee.id)}, ${sql(date)}, ${checkInAt ? sql(checkInAt) : "NULL"}, ${checkOutAt ? sql(checkOutAt) : "NULL"}, ${sql(adminId)}, ${sql(adminId)});`,
    );
    if (checkInAt)
      out.push(
        `INSERT INTO attendance_checkpoints (id, attendance_id, employee_id, type, captured_at, source, request_id, created_by, updated_by) VALUES (${sql(checkInId)}, ${sql(attendanceId)}, ${sql(employee.id)}, 'CHECK_IN', ${sql(checkInAt)}, 'MANUAL', ${sql(`demo-${attendanceId}-in`)}, ${sql(adminId)}, ${sql(adminId)});`,
      );
    if (checkOutAt)
      out.push(
        `INSERT INTO attendance_checkpoints (id, attendance_id, employee_id, type, captured_at, source, request_id, created_by, updated_by) VALUES (${sql(checkOutId)}, ${sql(attendanceId)}, ${sql(employee.id)}, 'CHECK_OUT', ${sql(checkOutAt)}, 'MANUAL', ${sql(`demo-${attendanceId}-out`)}, ${sql(adminId)}, ${sql(adminId)});`,
      );
  }
}
out.push("COMMIT;");
out.push("SET FOREIGN_KEY_CHECKS = 1;");
process.stdout.write(`${out.join("\n")}\n`);
