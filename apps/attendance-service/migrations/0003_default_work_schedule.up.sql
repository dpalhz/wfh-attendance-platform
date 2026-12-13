INSERT INTO work_schedules (id, start_time, end_time, effective_from)
VALUES ('00000000-0000-4000-8000-000000000001', '08:00:00', '17:00:00', '1000-01-01')
ON DUPLICATE KEY UPDATE id = id;
