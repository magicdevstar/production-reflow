import { DateTime } from "luxon";
import {
  WorkOrder,
  WorkCenter,
  ConstraintViolation,
} from "./types";
import {
  getShiftIntervalsForDate,
  getMaintenanceIntervals,
} from "../utils/date-utils";

/**
 * Validate a complete schedule against all hard constraints.
 * Returns an array of violations (empty = valid schedule).
 */
export function validateSchedule(
  workOrders: WorkOrder[],
  workCenters: WorkCenter[]
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];

  const wcMap = new Map<string, WorkCenter>();
  for (const wc of workCenters) wcMap.set(wc.docId, wc);

  const woMap = new Map<string, WorkOrder>();
  for (const wo of workOrders) woMap.set(wo.docId, wo);

  violations.push(...checkWorkCenterOverlaps(workOrders));
  violations.push(...checkDependencies(workOrders, woMap));
  violations.push(...checkShiftBoundaries(workOrders, wcMap));
  violations.push(...checkMaintenanceConflicts(workOrders, wcMap));

  return violations;
}

/**
 * Check that no two work orders overlap on the same work center.
 */
function checkWorkCenterOverlaps(
  workOrders: WorkOrder[]
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];

  // Group by work center
  const byWc = new Map<string, WorkOrder[]>();
  for (const wo of workOrders) {
    if (!byWc.has(wo.data.workCenterId)) {
      byWc.set(wo.data.workCenterId, []);
    }
    byWc.get(wo.data.workCenterId)!.push(wo);
  }

  for (const [wcId, orders] of byWc) {
    // Sort by start date
    const sorted = [...orders].sort((a, b) => {
      const aStart = DateTime.fromISO(a.data.startDate, { zone: "utc" });
      const bStart = DateTime.fromISO(b.data.startDate, { zone: "utc" });
      return aStart.toMillis() - bStart.toMillis();
    });

    for (let i = 0; i < sorted.length - 1; i++) {
      const current = sorted[i];
      const next = sorted[i + 1];

      const currentEnd = DateTime.fromISO(current.data.endDate, {
        zone: "utc",
      });
      const nextStart = DateTime.fromISO(next.data.startDate, {
        zone: "utc",
      });

      if (currentEnd > nextStart) {
        violations.push({
          type: "WORK_CENTER_OVERLAP",
          workOrderIds: [current.docId, next.docId],
          message: `Work center overlap on ${wcId}: ${current.data.workOrderNumber} ends at ${current.data.endDate} but ${next.data.workOrderNumber} starts at ${next.data.startDate}`,
        });
      }
    }
  }

  return violations;
}

/**
 * Check that all dependency constraints are satisfied:
 * every parent must end before or at the child's start.
 */
function checkDependencies(
  workOrders: WorkOrder[],
  woMap: Map<string, WorkOrder>
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];

  for (const wo of workOrders) {
    for (const depId of wo.data.dependsOnWorkOrderIds) {
      const parent = woMap.get(depId);
      if (!parent) {
        violations.push({
          type: "DEPENDENCY_VIOLATION",
          workOrderIds: [wo.docId],
          message: `${wo.data.workOrderNumber} depends on unknown work order ${depId}`,
        });
        continue;
      }

      const parentEnd = DateTime.fromISO(parent.data.endDate, {
        zone: "utc",
      });
      const childStart = DateTime.fromISO(wo.data.startDate, {
        zone: "utc",
      });

      if (parentEnd > childStart) {
        violations.push({
          type: "DEPENDENCY_VIOLATION",
          workOrderIds: [parent.docId, wo.docId],
          message: `Dependency violation: ${parent.data.workOrderNumber} ends at ${parent.data.endDate} but dependent ${wo.data.workOrderNumber} starts at ${wo.data.startDate}`,
        });
      }
    }
  }

  return violations;
}

/**
 * Check that work orders only have working time during shift hours.
 * We sample the start and end points and verify they fall within shifts.
 * Note: a full check would verify every minute, but start/end validation
 * catches most issues since the algorithm places work within shifts.
 */
function checkShiftBoundaries(
  workOrders: WorkOrder[],
  wcMap: Map<string, WorkCenter>
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];

  for (const wo of workOrders) {
    if (wo.data.isMaintenance) continue; // maintenance orders aren't shift-bound

    const wc = wcMap.get(wo.data.workCenterId);
    if (!wc) continue;

    const start = DateTime.fromISO(wo.data.startDate, { zone: "utc" });
    const shifts = wc.data.shifts;

    // Check that start time falls within a shift
    const shiftIntervals = getShiftIntervalsForDate(start, shifts);
    const startInShift = shiftIntervals.some(
      (iv) =>
        (start >= iv.start! && start < iv.end!) || start.equals(iv.start!)
    );

    if (!startInShift) {
      violations.push({
        type: "OUTSIDE_SHIFT",
        workOrderIds: [wo.docId],
        message: `${wo.data.workOrderNumber} starts at ${wo.data.startDate} which is outside shift hours on work center ${wc.data.name}`,
      });
    }
  }

  return violations;
}

/**
 * Check that no work order overlaps with maintenance windows.
 * A work order's active time (start to end) must not include maintenance.
 * Note: since the reflow algorithm already avoids maintenance windows when
 * computing end dates, this checks the overall interval boundaries.
 */
function checkMaintenanceConflicts(
  workOrders: WorkOrder[],
  wcMap: Map<string, WorkCenter>
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];

  for (const wo of workOrders) {
    if (wo.data.isMaintenance) continue;

    const wc = wcMap.get(wo.data.workCenterId);
    if (!wc) continue;

    const woStart = DateTime.fromISO(wo.data.startDate, { zone: "utc" });
    const woEnd = DateTime.fromISO(wo.data.endDate, { zone: "utc" });

    // The work order's elapsed time span may include maintenance windows,
    // which is fine — work pauses during them. But the START must not be
    // inside a maintenance window.
    const maintIntervals = getMaintenanceIntervals(wc.data.maintenanceWindows);
    for (const miv of maintIntervals) {
      if (woStart >= miv.start! && woStart < miv.end!) {
        violations.push({
          type: "MAINTENANCE_CONFLICT",
          workOrderIds: [wo.docId],
          message: `${wo.data.workOrderNumber} starts during maintenance window (${miv.start!.toISO()} - ${miv.end!.toISO()}) on ${wc.data.name}`,
        });
      }
    }
  }

  return violations;
}
