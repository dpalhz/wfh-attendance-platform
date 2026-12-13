SET @attendance_photo_index_sql = IF(
  EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'attendance_checkpoints'
      AND index_name = 'uq_attendance_normal_checkpoint_photo'
  ),
  'SELECT 1',
  'CREATE UNIQUE INDEX uq_attendance_normal_checkpoint_photo
   ON attendance_checkpoints ((CASE WHEN source = ''NORMAL'' THEN file_id END))'
);
PREPARE attendance_photo_index FROM @attendance_photo_index_sql;
EXECUTE attendance_photo_index;
DEALLOCATE PREPARE attendance_photo_index;
