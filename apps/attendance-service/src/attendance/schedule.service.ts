import { status, type Metadata } from "@grpc/grpc-js";
import { Injectable } from "@nestjs/common";
import { workScheduleTimePattern } from "@wfh/contracts";
import type { GetScheduleRequest__Output } from "@wfh/contracts/generated/attendance/v1/GetScheduleRequest";
import type { SetScheduleRequest__Output } from "@wfh/contracts/generated/attendance/v1/SetScheduleRequest";
import type { WorkSchedule } from "@wfh/contracts/generated/attendance/v1/WorkSchedule";
import { attendanceConfig, scheduleConfig } from "../config";
import { ScheduleRepository } from "../infrastructure/schedule.repository";
import { attendanceDay, isCalendarDate } from "./attendance-dates";
import { attendanceError } from "./attendance-errors";
import { AttendancePeers } from "./attendance-peers";

function requireFutureDate(date: string) {
  if (date <= attendanceDay(new Date())) {
    throw attendanceError(
      status.FAILED_PRECONDITION,
      `The effective date must be after today in ${attendanceConfig.timezone}.`,
    );
  }
}

@Injectable()
export class ScheduleService {
  constructor(
    private readonly repository: ScheduleRepository,
    private readonly peers: AttendancePeers,
  ) {}

  async get(
    request: GetScheduleRequest__Output,
    metadata: Metadata,
  ): Promise<WorkSchedule> {
    await this.peers.authenticate(metadata);
    const date = request.date ?? attendanceDay(new Date());
    if (!isCalendarDate(date)) {
      throw attendanceError(status.INVALID_ARGUMENT, "Invalid schedule date.");
    }
    const schedule = await this.repository.findEffective(date);
    if (!schedule) {
      throw attendanceError(status.NOT_FOUND, "Work schedule not found.");
    }
    return { ...schedule, rateWeekdays: scheduleConfig.rateWeekdays };
  }

  async set(
    request: SetScheduleRequest__Output,
    metadata: Metadata,
  ): Promise<WorkSchedule> {
    const { actor } = await this.peers.authenticate(metadata);
    if (actor.role !== "ROLE_ADMIN") {
      throw attendanceError(status.PERMISSION_DENIED, "Permission denied.");
    }
    const { startTime, endTime, effectiveFrom } = request;
    if (
      !workScheduleTimePattern.test(startTime) ||
      !workScheduleTimePattern.test(endTime) ||
      startTime >= endTime ||
      !isCalendarDate(effectiveFrom)
    ) {
      throw attendanceError(
        status.INVALID_ARGUMENT,
        "Invalid work hours or effective date.",
      );
    }
    const schedule = {
      startTime,
      endTime,
      effectiveFrom,
      timezone: attendanceConfig.timezone,
    };
    requireFutureDate(effectiveFrom);
    await this.repository.transaction(async (connection) => {
      await this.repository.save(connection, schedule, actor.userId);
      requireFutureDate(effectiveFrom);
    });
    return { ...schedule, rateWeekdays: scheduleConfig.rateWeekdays };
  }
}
