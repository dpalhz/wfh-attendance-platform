CREATE TABLE IF NOT EXISTS employee_account_audit_logs (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  action ENUM('PASSWORD_RESET', 'DEACTIVATED') NOT NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_by CHAR(36) NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  deleted_by CHAR(36) NULL,
  deleted_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  KEY idx_employee_account_audit_user_time (user_id, created_at),
  CONSTRAINT fk_employee_account_audit_logs_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
