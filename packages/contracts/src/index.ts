import { resolve } from "node:path";

export {
  attendanceStatuses,
  correctionStatuses,
  correctionTextMaxBytes,
  punctualities,
  utcTimestampPattern,
  workScheduleTimePattern,
  type AttendanceStatus,
  type CorrectionStatus,
  type Punctuality,
} from "./attendance";
export {
  authorizationHeader,
  employeeAuthRpcKeyHeader,
  refreshTokenPattern,
  requestIdPattern,
  usernamePattern,
  uuidPattern,
} from "./auth";
export type { HealthRequest } from "./generated/common/v1/HealthRequest";
export type { HealthResponse__Output as HealthResponse } from "./generated/common/v1/HealthResponse";
export { maxListPageSize, maxListSearchLength, sortOrders } from "./pagination";
export {
  correctionEvidenceMaxBytes,
  filePurposes,
  type StoragePurpose,
} from "./storage";

export const requestIdHeader = "x-request-id";

export const grpcServices = {
  auth: { package: "auth.v1", service: "AuthService", proto: "auth.proto" },
  employee: {
    package: "employee.v1",
    service: "EmployeeService",
    proto: "employee.proto",
  },
  attendance: {
    package: "attendance.v1",
    service: "AttendanceService",
    proto: "attendance.proto",
  },
  storage: {
    package: "storage.v1",
    service: "StorageService",
    proto: "storage.proto",
  },
} as const;

export type ServiceName = keyof typeof grpcServices;
export const serviceNames = Object.keys(grpcServices) as ServiceName[];

const protoDirectory = resolve(__dirname, "../proto");

export function grpcOptions(name: ServiceName) {
  const { package: grpcPackage, proto } = grpcServices[name];

  return {
    package: grpcPackage,
    protoPath: resolve(protoDirectory, proto),
    loader: {
      includeDirs: [protoDirectory],
      longs: String,
      enums: String,
      defaults: true,
    },
  };
}
