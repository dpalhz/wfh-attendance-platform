SET @migration_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = DATABASE() AND table_name = 'employees' AND column_name = 'lifecycle_state'),
  'ALTER TABLE employees DROP INDEX idx_employees_lifecycle_updated, DROP COLUMN lifecycle_state',
  'SELECT 1'
);
PREPARE lifecycle_migration FROM @migration_ddl;
EXECUTE lifecycle_migration;
DEALLOCATE PREPARE lifecycle_migration;
