ALTER TABLE attendances
  ADD KEY idx_attendances_visible_date (deleted_at, attendance_date DESC, employee_id);

ALTER TABLE attendance_corrections
  ADD KEY idx_corrections_visible_created (deleted_at, created_at DESC, id),
  ADD KEY idx_corrections_employee_created (employee_id, deleted_at, created_at DESC, id);
