ALTER TABLE employees
  ADD KEY idx_employees_visible_created (lifecycle_state, deleted_at, created_at DESC, id);
