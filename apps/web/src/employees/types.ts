export type EmployeeStatus = "ACTIVE" | "INACTIVE";

export interface EmployeeFields {
  employeeNumber: string;
  fullName: string;
  email: string;
}

export interface Employee extends EmployeeFields {
  employeeId: string;
  status: EmployeeStatus;
}

export interface EmployeeList {
  data: Employee[];
  meta: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface Credentials {
  username: string;
  email?: string;
  temporaryPassword: string;
}
