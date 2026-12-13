export function addEmployeeListPredicates(
  predicates: string[],
  parameters: (string | number)[],
  filters: { employeeId?: string; employeeIds?: string[] },
) {
  if (filters.employeeId) {
    predicates.push("employee_id = ?");
    parameters.push(filters.employeeId);
  }
  if (filters.employeeIds) {
    predicates.push(`employee_id IN (
      SELECT id COLLATE utf8mb4_0900_ai_ci
      FROM JSON_TABLE(?, '$[*]' COLUMNS (id CHAR(36) CHARACTER SET utf8mb4 PATH '$')) AS matches
    )`);
    parameters.push(JSON.stringify(filters.employeeIds));
  }
}
