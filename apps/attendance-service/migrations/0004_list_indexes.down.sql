ALTER TABLE attendance_corrections
  DROP KEY idx_corrections_employee_created,
  DROP KEY idx_corrections_visible_created;

ALTER TABLE attendances DROP KEY idx_attendances_visible_date;
