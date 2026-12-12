import { BadGatewayException, SetMetadata } from "@nestjs/common";
import type { Identity__Output } from "@wfh/contracts/generated/auth/v1/Identity";

export const publicKey = Symbol("public-route");
export const permissionsKey = Symbol("permissions");
export const Public = () => SetMetadata(publicKey, true);

const sharedPermissions = [
  "auth.password.change",
  "schedule.read",
  "files.read",
] as const;

const rolePermissions = {
  ADMIN: [
    ...sharedPermissions,
    "employee.create",
    "employee.read",
    "employee.update",
    "employee.delete",
    "employee.reset",
    "attendance.read.all",
    "correction.read.all",
    "correction.approve",
    "correction.reject",
    "schedule.write",
    "dashboard.read",
  ],
  EMPLOYEE: [
    ...sharedPermissions,
    "employee.read.self",
    "attendance.checkin",
    "attendance.checkout",
    "attendance.read.self",
    "correction.create",
    "correction.cancel",
    "correction.read.self",
    "files.upload",
  ],
} as const;

type Role = keyof typeof rolePermissions;
type Permission = (typeof rolePermissions)[Role][number];

export const Permissions = (...permissions: Permission[]) =>
  SetMetadata(permissionsKey, permissions);

export function publicIdentity(identity: Identity__Output | null | undefined) {
  if (
    !identity?.userId ||
    (identity.role !== "ROLE_ADMIN" && identity.role !== "ROLE_EMPLOYEE")
  ) {
    throw new BadGatewayException();
  }

  return {
    userId: identity.userId,
    employeeId: identity.employeeId,
    role:
      identity.role === "ROLE_ADMIN"
        ? ("ADMIN" as const)
        : ("EMPLOYEE" as const),
    mustChangePassword: identity.mustChangePassword,
  };
}

export function hasPermissions(
  identity: ReturnType<typeof publicIdentity>,
  required?: readonly Permission[],
): boolean {
  if (!required?.length) {
    return false;
  }

  const granted: readonly Permission[] = rolePermissions[identity.role];
  return required.every((permission) => {
    return (
      granted.includes(permission) &&
      (!identity.mustChangePassword || permission === "auth.password.change")
    );
  });
}
