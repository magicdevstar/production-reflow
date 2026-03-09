import { DateTime, Interval } from "luxon";
import { Shift, MaintenanceWindow, WorkCenter } from "../reflow/types";

// ============================================================
// Shift Helpers
// ============================================================

/**
 * Get the shift windows for a specific date on a work center.
 * Returns sorted intervals of working time for that calendar day.
 */
export function getShiftIntervalsForDate(
  date: DateTime,
  shifts: Shift[]
): Interval[] {
  const dayOfWeek = date.weekday % 7; // Luxon: 1=Mon..7=Sun → convert to 0=Sun..6=Sat
  const dayShifts = shifts.filter((s) => s.dayOfWeek === dayOfWeek);

  return dayShifts
    .map((s) => {
      const start = date.startOf("day").set({ hour: s.startHour });
      const end = date.startOf("day").set({ hour: s.endHour });
      return Interval.fromDateTimes(start, end);
    })
    .filter((iv): iv is Interval => iv.isValid)
    .sort((a, b) => a.start!.toMillis() - b.start!.toMillis());
}

/**
 * Check if a specific moment falls within any shift on its work center.
 */
export function isWithinShift(dt: DateTime, shifts: Shift[]): boolean {
  const intervals = getShiftIntervalsForDate(dt, shifts);
  return intervals.some((iv) => iv.contains(dt) || iv.start!.equals(dt));
}

/**
 * Check if a specific moment falls within any maintenance window.
 */
export function isInMaintenanceWindow(
  dt: DateTime,
  maintenanceWindows: MaintenanceWindow[]
): boolean {
  return maintenanceWindows.some((mw) => {
    const start = DateTime.fromISO(mw.startDate, { zone: "utc" });
    const end = DateTime.fromISO(mw.endDate, { zone: "utc" });
    return dt >= start && dt < end;
  });
}

/**
 * Get maintenance windows as Luxon Intervals for a work center.
 */
export function getMaintenanceIntervals(
  maintenanceWindows: MaintenanceWindow[]
): Interval[] {
  return maintenanceWindows
    .map((mw) => {
      const start = DateTime.fromISO(mw.startDate, { zone: "utc" });
      const end = DateTime.fromISO(mw.endDate, { zone: "utc" });
      return Interval.fromDateTimes(start, end);
    })
    .filter((iv): iv is Interval => iv.isValid);
}

// ============================================================
// Core: Find next workable time
// ============================================================

/**
 * Given a datetime, find the next moment that is:
 * 1. Within a shift
 * 2. Not inside a maintenance window
 *
 * Scans forward day-by-day up to 365 days to find a valid slot.
 */
export function getNextWorkableTime(
  dt: DateTime,
  workCenter: WorkCenter
): DateTime {
  const { shifts, maintenanceWindows } = workCenter.data;
  const maintIntervals = getMaintenanceIntervals(maintenanceWindows);

  let cursor = dt;
  const maxSearch = dt.plus({ days: 365 });

  while (cursor < maxSearch) {
    const shiftIntervals = getShiftIntervalsForDate(cursor, shifts);

    for (const shiftIv of shiftIntervals) {
      // If cursor is before this shift, snap to shift start
      let candidate = cursor < shiftIv.start! ? shiftIv.start! : cursor;

      // If cursor is past this shift, skip it
      if (candidate >= shiftIv.end!) continue;

      // Check maintenance: if candidate is inside a maintenance window,
      // skip past the maintenance window end
      const maintConflict = maintIntervals.find(
        (miv) => candidate >= miv.start! && candidate < miv.end!
      );
      if (maintConflict) {
        candidate = maintConflict.end!;
        // candidate may now be outside this shift, continue to re-check
        if (candidate >= shiftIv.end!) continue;
      }

      // Double-check no other maintenance window
      const stillInMaint = maintIntervals.some(
        (miv) => candidate >= miv.start! && candidate < miv.end!
      );
      if (stillInMaint) continue;

      return candidate;
    }

    // Move to next day
    cursor = cursor.plus({ days: 1 }).startOf("day");
  }

  throw new Error(
    `Could not find workable time within 365 days for work center ${workCenter.data.name}`
  );
}

// ============================================================
// Core: Calculate end date given duration and shift constraints
// ============================================================

/**
 * Calculate the end date for a work order, accounting for:
 * - Shift boundaries (work pauses outside shifts)
 * - Maintenance windows (work pauses during maintenance)
 *
 * Returns the DateTime when all `durationMinutes` of work are completed.
 *
 * Algorithm: walk through shift intervals starting from startDate,
 * consuming available working minutes from each shift block,
 * skipping maintenance windows, until all duration is consumed.
 */
export function calculateEndDate(
  startDate: DateTime,
  durationMinutes: number,
  workCenter: WorkCenter
): DateTime {
  const { shifts, maintenanceWindows } = workCenter.data;
  const maintIntervals = getMaintenanceIntervals(maintenanceWindows);

  let remainingMinutes = durationMinutes;
  let cursor = getNextWorkableTime(startDate, workCenter);
  const maxSearch = cursor.plus({ days: 365 });

  while (remainingMinutes > 0 && cursor < maxSearch) {
    const shiftIntervals = getShiftIntervalsForDate(cursor, shifts);

    for (const shiftIv of shiftIntervals) {
      if (remainingMinutes <= 0) break;

      // Skip shifts that are already past
      if (cursor >= shiftIv.end!) continue;

      // Snap to shift start if before it
      if (cursor < shiftIv.start!) cursor = shiftIv.start!;

      // Work through this shift, handling maintenance windows within it
      while (cursor < shiftIv.end! && remainingMinutes > 0) {
        // Check for maintenance conflict
        const maintConflict = maintIntervals.find(
          (miv) => cursor >= miv.start! && cursor < miv.end!
        );
        if (maintConflict) {
          cursor = maintConflict.end!;
          continue;
        }

        // Find the end of the current workable block:
        // min(shift end, next maintenance start, cursor + remaining)
        let blockEnd = shiftIv.end!;

        // Check if maintenance starts before shift ends
        for (const miv of maintIntervals) {
          if (miv.start! > cursor && miv.start! < blockEnd) {
            blockEnd = miv.start!;
          }
        }

        // Calculate available minutes in this block
        const availableMinutes = blockEnd.diff(cursor, "minutes").minutes;
        const minutesToConsume = Math.min(availableMinutes, remainingMinutes);

        cursor = cursor.plus({ minutes: minutesToConsume });
        remainingMinutes -= minutesToConsume;
      }
    }

    if (remainingMinutes > 0) {
      // Move to next calendar day
      cursor = cursor.plus({ days: 1 }).startOf("day");
    }
  }

  if (remainingMinutes > 0) {
    throw new Error(
      `Could not schedule ${durationMinutes} minutes of work within 365 days on ${workCenter.data.name}`
    );
  }

  return cursor;
}

// ============================================================
// Helpers for calculating working minutes between two dates
// ============================================================

/**
 * Calculate total working minutes between two dates on a work center.
 * Useful for metrics and validation.
 */
export function calculateWorkingMinutesBetween(
  start: DateTime,
  end: DateTime,
  workCenter: WorkCenter
): number {
  const { shifts, maintenanceWindows } = workCenter.data;
  const maintIntervals = getMaintenanceIntervals(maintenanceWindows);

  let totalMinutes = 0;
  let cursor = start;

  while (cursor < end) {
    const shiftIntervals = getShiftIntervalsForDate(cursor, shifts);

    for (const shiftIv of shiftIntervals) {
      if (cursor >= end) break;
      if (cursor >= shiftIv.end!) continue;

      const effectiveStart = cursor < shiftIv.start! ? shiftIv.start! : cursor;
      if (effectiveStart >= end) break;

      let blockCursor = effectiveStart;
      while (blockCursor < shiftIv.end! && blockCursor < end) {
        const maintConflict = maintIntervals.find(
          (miv) => blockCursor >= miv.start! && blockCursor < miv.end!
        );
        if (maintConflict) {
          blockCursor = maintConflict.end!;
          continue;
        }

        let blockEnd = shiftIv.end! < end ? shiftIv.end! : end;
        for (const miv of maintIntervals) {
          if (miv.start! > blockCursor && miv.start! < blockEnd) {
            blockEnd = miv.start!;
          }
        }

        totalMinutes += blockEnd.diff(blockCursor, "minutes").minutes;
        blockCursor = blockEnd;
      }
    }

    cursor = cursor.plus({ days: 1 }).startOf("day");
  }

  return totalMinutes;
}

/**
 * Calculate total available shift minutes for a work center in a date range.
 */
export function calculateTotalShiftMinutes(
  start: DateTime,
  end: DateTime,
  workCenter: WorkCenter
): number {
  const { shifts } = workCenter.data;
  let totalMinutes = 0;
  let cursor = start.startOf("day");

  while (cursor < end) {
    const shiftIntervals = getShiftIntervalsForDate(cursor, shifts);
    for (const shiftIv of shiftIntervals) {
      const effectiveStart = shiftIv.start! < start ? start : shiftIv.start!;
      const effectiveEnd = shiftIv.end! > end ? end : shiftIv.end!;
      if (effectiveStart < effectiveEnd) {
        totalMinutes += effectiveEnd.diff(effectiveStart, "minutes").minutes;
      }
    }
    cursor = cursor.plus({ days: 1 });
  }

  return totalMinutes;
}
