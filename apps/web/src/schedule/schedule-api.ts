import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/session";

export interface ScheduleFields {
  startTime: string;
  endTime: string;
  effectiveFrom: string;
}

export interface WorkSchedule extends ScheduleFields {
  timezone: string;
  rateWeekdays: number[];
}

export function useWorkSchedule(date?: string, enabled = true) {
  const { request } = useAuth();
  return useQuery({
    queryKey: ["work-schedule", date],
    queryFn: ({ signal }) =>
      request<WorkSchedule>(
        date
          ? `/work-schedule?date=${encodeURIComponent(date)}`
          : "/work-schedule",
        { signal },
      ),
    enabled,
  });
}
