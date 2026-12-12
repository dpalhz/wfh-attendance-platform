CREATE TABLE IF NOT EXISTS employee_account_provisionings (
  operation_id CHAR(36) NOT NULL,
  employee_id CHAR(36) NOT NULL,
  user_id CHAR(36) NULL,
  cancelled_at DATETIME(6) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_by CHAR(36) NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  deleted_by CHAR(36) NULL,
  deleted_at DATETIME(6) NULL,
  PRIMARY KEY (operation_id),
  UNIQUE KEY uq_employee_provisionings_employee (employee_id),
  CONSTRAINT fk_employee_provisionings_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
