SET @migration_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = DATABASE() AND table_name = 'employees' AND column_name = 'lifecycle_state'),
  'SELECT 1',
  'ALTER TABLE employees ADD COLUMN lifecycle_state ENUM(''PROVISIONING'', ''READY'', ''DELETING'') NOT NULL DEFAULT ''READY'',
   ADD KEY idx_employees_lifecycle_updated (lifecycle_state, deleted_at, updated_at)'
);
PREPARE lifecycle_migration FROM @migration_ddl;
EXECUTE lifecycle_migration;
DEALLOCATE PREPARE lifecycle_migration;
