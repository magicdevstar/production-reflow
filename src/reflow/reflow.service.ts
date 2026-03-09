import { DateTime } from "luxon";
import {
  ReflowInput,
  ReflowResult,
  WorkOrder,
  WorkCenter,
  ScheduleChange,
  ReflowMetrics,
} from "./types";
import {
  getNextWorkableTime,
  calculateEndDate,
  calculateTotalShiftMinutes,
} from "../utils/date-utils";
import { validateSchedule } from "./constraint-checker";

// ============================================================
// DAG: Topological Sort with Cycle Detection
// ============================================================

/**
 * Perform topological sort on work orders using Kahn's algorithm.
 * Returns ordered work order IDs (parents before children).
 * Throws if a circular dependency is detected.
 *
 * Within the same dependency level, orders are sorted by original start date
 * (earliest first) so that the greedy scheduler respects intended ordering.
 */
function topologicalSort(workOrders: WorkOrder[]): string[] {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>(); // parent → children
  const allIds = new Set<string>();
  const startDateMap = new Map<string, number>(); // docId → start millis

  // Initialize
  for (const wo of workOrders) {
    allIds.add(wo.docId);
    if (!inDegree.has(wo.docId)) inDegree.set(wo.docId, 0);
    if (!adjacency.has(wo.docId)) adjacency.set(wo.docId, []);
    startDateMap.set(
      wo.docId,
      DateTime.fromISO(wo.data.startDate, { zone: "utc" }).toMillis()
    );
  }

  // Build graph
  for (const wo of workOrders) {
    for (const depId of wo.data.dependsOnWorkOrderIds) {
      if (!allIds.has(depId)) {
        throw new Error(
          `Work order ${wo.docId} depends on unknown work order ${depId}`
        );
      }
      adjacency.get(depId)!.push(wo.docId);
      inDegree.set(wo.docId, (inDegree.get(wo.docId) || 0) + 1);
    }
  }

  // Kahn's algorithm with priority by original start date
  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }
  // Sort initial queue by start date
  queue.sort((a, b) => (startDateMap.get(a) || 0) - (startDateMap.get(b) || 0));

  const sorted: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    sorted.push(current);
    const newlyReady: string[] = [];
    for (const child of adjacency.get(current) || []) {
      const newDeg = inDegree.get(child)! - 1;
      inDegree.set(child, newDeg);
      if (newDeg === 0) newlyReady.push(child);
    }
    // Insert newly ready items in start-date order
    if (newlyReady.length > 0) {
      newlyReady.sort(
        (a, b) => (startDateMap.get(a) || 0) - (startDateMap.get(b) || 0)
      );
      // Merge into queue maintaining sort order
      for (const item of newlyReady) {
        const insertIdx = queue.findIndex(
          (q) => (startDateMap.get(q) || 0) > (startDateMap.get(item) || 0)
        );
        if (insertIdx === -1) {
          queue.push(item);
        } else {
          queue.splice(insertIdx, 0, item);
        }
      }
    }
  }

  if (sorted.length !== allIds.size) {
    const sortedSet = new Set(sorted);
    const inCycle = [...allIds].filter((id) => !sortedSet.has(id));
    throw new Error(
      `Circular dependency detected among work orders: ${inCycle.join(", ")}`
    );
  }

  return sorted;
}

// ============================================================
// Reflow Service
// ============================================================

export class ReflowService {
  /**
   * Main reflow algorithm.
   *
   * Strategy:
   * 1. Topologically sort work orders by dependencies (DAG)
   * 2. Process each work order in dependency order:
   *    a. Maintenance orders are fixed — record their scheduled times
   *    b. For each non-maintenance order, compute earliest start:
   *       - After all parent dependencies complete
   *       - After any prior order on the same work center completes (no overlaps)
   *       - At a valid shift time (not in maintenance window)
   *    c. Calculate end date using shift-aware duration
   * 3. Validate the final schedule
   * 4. Compute metrics
   *
   * @upgrade: Add backtracking or constraint-programming solver (e.g. OR-Tools)
   * to find globally optimal placement instead of greedy-only.
   * @upgrade: Use manufacturing order due dates as soft constraints to prioritize
   * orders at risk of missing their deadlines.
   * @upgrade: Support holiday calendars and date-specific shift overrides.
   */
  reflow(input: ReflowInput): ReflowResult {
    const { workOrders, workCenters } = input;

    // Build lookup maps
    const workCenterMap = new Map<string, WorkCenter>();
    for (const wc of workCenters) {
      workCenterMap.set(wc.docId, wc);
    }

    const workOrderMap = new Map<string, WorkOrder>();
    for (const wo of workOrders) {
      workOrderMap.set(wo.docId, wo);
    }

    // Step 1: Topological sort
    const sortedIds = topologicalSort(workOrders);

    // Track scheduled end times per work order (for dependency resolution)
    const scheduledEndTimes = new Map<string, DateTime>();

    // Track the latest scheduled end per work center (for conflict avoidance).
    // Only the most recent end time matters since orders are placed sequentially.
    const workCenterLastEnd = new Map<
      string,
      { end: DateTime; workOrderId: string }
    >();

    const changes: ScheduleChange[] = [];
    const updatedWorkOrders: WorkOrder[] = [];

    // Step 2: Process each work order in topological order
    for (const woId of sortedIds) {
      const wo = workOrderMap.get(woId)!;
      const wc = workCenterMap.get(wo.data.workCenterId);

      if (!wc) {
        throw new Error(
          `Work center ${wo.data.workCenterId} not found for work order ${woId}`
        );
      }

      // Maintenance orders cannot be moved
      if (wo.data.isMaintenance) {
        const start = DateTime.fromISO(wo.data.startDate, { zone: "utc" });
        const end = DateTime.fromISO(wo.data.endDate, { zone: "utc" });
        scheduledEndTimes.set(woId, end);

        // Record on work center timeline
        workCenterLastEnd.set(wo.data.workCenterId, {
          end,
          workOrderId: woId,
        });

        updatedWorkOrders.push({ ...wo });
        continue;
      }

      // Compute earliest possible start
      let earliestStart = DateTime.fromISO(wo.data.startDate, { zone: "utc" });
      const reasons: string[] = [];

      // (a) Dependency constraint: must start after all parents finish
      for (const depId of wo.data.dependsOnWorkOrderIds) {
        const depEnd = scheduledEndTimes.get(depId);
        if (depEnd && depEnd > earliestStart) {
          earliestStart = depEnd;
          const depWo = workOrderMap.get(depId)!;
          reasons.push(
            `Delayed by dependency on ${depWo.data.workOrderNumber} (${depId})`
          );
        }
      }

      // (b) Work center conflict: must start after the last order on this WC finishes
      const lastOnWc = workCenterLastEnd.get(wo.data.workCenterId);
      if (lastOnWc && lastOnWc.end > earliestStart) {
        earliestStart = lastOnWc.end;
        reasons.push(
          `Delayed by work center conflict with ${lastOnWc.workOrderId}`
        );
      }

      // (c) Snap to next workable time (shift + maintenance aware)
      const snappedStart = getNextWorkableTime(earliestStart, wc);
      if (!snappedStart.equals(earliestStart)) {
        if (
          !reasons.some((r) => r.includes("shift") || r.includes("maintenance"))
        ) {
          reasons.push("Adjusted to next available shift time");
        }
      }

      // (d) Calculate end date with shift-aware duration
      const newEnd = calculateEndDate(
        snappedStart,
        wo.data.durationMinutes,
        wc
      );

      // Record
      scheduledEndTimes.set(woId, newEnd);
      workCenterLastEnd.set(wo.data.workCenterId, {
        end: newEnd,
        workOrderId: woId,
      });

      // Build updated work order
      const updatedWo: WorkOrder = {
        ...wo,
        data: {
          ...wo.data,
          startDate: snappedStart.toISO()!,
          endDate: newEnd.toISO()!,
        },
      };
      updatedWorkOrders.push(updatedWo);

      // Track change if dates moved
      const originalStart = DateTime.fromISO(wo.data.startDate, {
        zone: "utc",
      });
      const originalEnd = DateTime.fromISO(wo.data.endDate, { zone: "utc" });
      const startDelta = snappedStart.diff(originalStart, "minutes").minutes;
      const endDelta = newEnd.diff(originalEnd, "minutes").minutes;

      if (Math.abs(startDelta) > 0.5 || Math.abs(endDelta) > 0.5) {
        // Report the larger of start or end shift to give a meaningful delta
        const reportedDelta =
          Math.abs(startDelta) >= Math.abs(endDelta)
            ? Math.round(startDelta)
            : Math.round(endDelta);
        changes.push({
          workOrderId: woId,
          workOrderNumber: wo.data.workOrderNumber,
          oldStartDate: wo.data.startDate,
          oldEndDate: wo.data.endDate,
          newStartDate: snappedStart.toISO()!,
          newEndDate: newEnd.toISO()!,
          deltaMinutes: reportedDelta,
          reasons: reasons.length > 0 ? reasons : ["Rescheduled to fit constraints"],
        });
      }
    }

    // Step 3: Validate the final schedule
    const violations = validateSchedule(updatedWorkOrders, workCenters);

    // Step 4: Compute metrics
    const metrics = this.computeMetrics(
      workOrders,
      updatedWorkOrders,
      workCenters,
      changes
    );

    // Build explanation
    const explanation = this.buildExplanation(changes, violations);

    return {
      updatedWorkOrders,
      changes,
      explanation,
      metrics,
      valid: violations.length === 0,
      violations,
    };
  }

  private computeMetrics(
    original: WorkOrder[],
    updated: WorkOrder[],
    workCenters: WorkCenter[],
    changes: ScheduleChange[]
  ): ReflowMetrics {
    // Σ (new_end_date - original_end_date) per the spec
    let totalDelayMinutes = 0;
    for (const change of changes) {
      const oldEnd = DateTime.fromISO(change.oldEndDate, { zone: "utc" });
      const newEnd = DateTime.fromISO(change.newEndDate, { zone: "utc" });
      const endDelta = newEnd.diff(oldEnd, "minutes").minutes;
      if (endDelta > 0) {
        totalDelayMinutes += Math.round(endDelta);
      }
    }

    // Utilization per work center
    const utilizationByWorkCenter: Record<string, number> = {};
    const workCenterMap = new Map<string, WorkCenter>();
    for (const wc of workCenters) workCenterMap.set(wc.docId, wc);

    // Group updated work orders by work center
    const woByWc = new Map<string, WorkOrder[]>();
    for (const wo of updated) {
      if (!woByWc.has(wo.data.workCenterId)) {
        woByWc.set(wo.data.workCenterId, []);
      }
      woByWc.get(wo.data.workCenterId)!.push(wo);
    }

    for (const wc of workCenters) {
      const orders = woByWc.get(wc.docId) || [];
      if (orders.length === 0) {
        utilizationByWorkCenter[wc.docId] = 0;
        continue;
      }

      // Find the time range spanned by all orders on this work center
      const starts = orders.map((wo) =>
        DateTime.fromISO(wo.data.startDate, { zone: "utc" })
      );
      const ends = orders.map((wo) =>
        DateTime.fromISO(wo.data.endDate, { zone: "utc" })
      );
      const rangeStart = starts.reduce((a, b) => (a < b ? a : b));
      const rangeEnd = ends.reduce((a, b) => (a > b ? a : b));

      const totalShiftMins = calculateTotalShiftMinutes(
        rangeStart,
        rangeEnd,
        wc
      );
      const totalWorkMins = orders.reduce(
        (sum, wo) => sum + wo.data.durationMinutes,
        0
      );

      utilizationByWorkCenter[wc.docId] =
        totalShiftMins > 0
          ? Math.round((totalWorkMins / totalShiftMins) * 100) / 100
          : 0;
    }

    return {
      totalDelayMinutes,
      workOrdersAffected: changes.length,
      workOrdersUnchanged: original.length - changes.length,
      utilizationByWorkCenter,
    };
  }

  private buildExplanation(
    changes: ScheduleChange[],
    violations: { message: string }[]
  ): string {
    const lines: string[] = [];

    if (changes.length === 0) {
      lines.push("No changes were necessary. The schedule is already valid.");
    } else {
      lines.push(`Reflow adjusted ${changes.length} work order(s):`);
      for (const change of changes) {
        lines.push(
          `  - ${change.workOrderNumber}: shifted by ${change.deltaMinutes} min. Reasons: ${change.reasons.join("; ")}`
        );
      }
    }

    if (violations.length > 0) {
      lines.push("");
      lines.push(`WARNING: ${violations.length} constraint violation(s) remain:`);
      for (const v of violations) {
        lines.push(`  - ${v.message}`);
      }
    } else {
      lines.push("");
      lines.push("All constraints satisfied. Schedule is valid.");
    }

    return lines.join("\n");
  }
}
