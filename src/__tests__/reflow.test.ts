import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { ReflowService } from "../reflow/reflow.service";
import { ReflowInput, WorkCenter, WorkOrder } from "../reflow/types";
import {
  calculateEndDate,
  getNextWorkableTime,
  isWithinShift,
  isInMaintenanceWindow,
} from "../utils/date-utils";
import { scenario1 } from "../data/scenario1-delay-cascade";
import { scenario2 } from "../data/scenario2-maintenance";
import { scenario3 } from "../data/scenario3-complex";

// ============================================================
// Helper: standard Mon-Fri 8AM-5PM work center
// ============================================================

function makeStandardWorkCenter(
  id = "wc-test",
  name = "Test Line"
): WorkCenter {
  return {
    docId: id,
    docType: "workCenter",
    data: {
      name,
      shifts: [
        { dayOfWeek: 1, startHour: 8, endHour: 17 },
        { dayOfWeek: 2, startHour: 8, endHour: 17 },
        { dayOfWeek: 3, startHour: 8, endHour: 17 },
        { dayOfWeek: 4, startHour: 8, endHour: 17 },
        { dayOfWeek: 5, startHour: 8, endHour: 17 },
      ],
      maintenanceWindows: [],
    },
  };
}

// ============================================================
// Date Utility Tests
// ============================================================

describe("Date Utilities", () => {
  const wc = makeStandardWorkCenter();

  describe("isWithinShift", () => {
    it("returns true during shift hours", () => {
      // Monday 10AM
      const dt = DateTime.fromISO("2026-03-09T10:00:00.000Z", { zone: "utc" });
      expect(isWithinShift(dt, wc.data.shifts)).toBe(true);
    });

    it("returns false outside shift hours", () => {
      // Monday 7AM (before 8AM shift)
      const dt = DateTime.fromISO("2026-03-09T07:00:00.000Z", { zone: "utc" });
      expect(isWithinShift(dt, wc.data.shifts)).toBe(false);
    });

    it("returns false on weekends", () => {
      // Saturday 10AM
      const dt = DateTime.fromISO("2026-03-14T10:00:00.000Z", { zone: "utc" });
      expect(isWithinShift(dt, wc.data.shifts)).toBe(false);
    });

    it("returns true at shift start boundary", () => {
      // Monday 8AM exactly
      const dt = DateTime.fromISO("2026-03-09T08:00:00.000Z", { zone: "utc" });
      expect(isWithinShift(dt, wc.data.shifts)).toBe(true);
    });
  });

  describe("isInMaintenanceWindow", () => {
    const windows = [
      {
        startDate: "2026-03-09T10:00:00.000Z",
        endDate: "2026-03-09T12:00:00.000Z",
        reason: "Test maintenance",
      },
    ];

    it("returns true during maintenance", () => {
      const dt = DateTime.fromISO("2026-03-09T11:00:00.000Z", { zone: "utc" });
      expect(isInMaintenanceWindow(dt, windows)).toBe(true);
    });

    it("returns false outside maintenance", () => {
      const dt = DateTime.fromISO("2026-03-09T09:00:00.000Z", { zone: "utc" });
      expect(isInMaintenanceWindow(dt, windows)).toBe(false);
    });
  });

  describe("getNextWorkableTime", () => {
    it("returns same time if already in shift", () => {
      const dt = DateTime.fromISO("2026-03-09T10:00:00.000Z", { zone: "utc" });
      const result = getNextWorkableTime(dt, wc);
      expect(result.toISO()).toBe(dt.toISO());
    });

    it("snaps to next shift start if outside shift", () => {
      // Monday 6AM → should snap to 8AM
      const dt = DateTime.fromISO("2026-03-09T06:00:00.000Z", { zone: "utc" });
      const result = getNextWorkableTime(dt, wc);
      expect(result.toISO()).toBe("2026-03-09T08:00:00.000Z");
    });

    it("skips weekends", () => {
      // Saturday 10AM → should snap to Monday 8AM
      const dt = DateTime.fromISO("2026-03-14T10:00:00.000Z", { zone: "utc" });
      const result = getNextWorkableTime(dt, wc);
      expect(result.toISO()).toBe("2026-03-16T08:00:00.000Z");
    });

    it("skips past maintenance windows", () => {
      const wcWithMaint: WorkCenter = {
        ...wc,
        data: {
          ...wc.data,
          maintenanceWindows: [
            {
              startDate: "2026-03-09T10:00:00.000Z",
              endDate: "2026-03-09T12:00:00.000Z",
            },
          ],
        },
      };
      const dt = DateTime.fromISO("2026-03-09T11:00:00.000Z", { zone: "utc" });
      const result = getNextWorkableTime(dt, wcWithMaint);
      expect(result.toISO()).toBe("2026-03-09T12:00:00.000Z");
    });
  });

  describe("calculateEndDate", () => {
    it("calculates end within same shift", () => {
      // 120 min starting Mon 8AM → ends Mon 10AM
      const start = DateTime.fromISO("2026-03-09T08:00:00.000Z", {
        zone: "utc",
      });
      const end = calculateEndDate(start, 120, wc);
      expect(end.toISO()).toBe("2026-03-09T10:00:00.000Z");
    });

    it("spans across shift boundary (spec example)", () => {
      // 120 min starting Mon 4PM, shift ends 5PM → 60 min Mon, 60 min Tue 8AM-9AM
      const start = DateTime.fromISO("2026-03-09T16:00:00.000Z", {
        zone: "utc",
      });
      const end = calculateEndDate(start, 120, wc);
      expect(end.toISO()).toBe("2026-03-10T09:00:00.000Z");
    });

    it("spans across weekend", () => {
      // 60 min starting Fri 4:30PM → shift ends 5PM (30 min), resume Mon 8AM → 30 min → 8:30AM
      const start = DateTime.fromISO("2026-03-13T16:30:00.000Z", {
        zone: "utc",
      });
      const end = calculateEndDate(start, 60, wc);
      expect(end.toISO()).toBe("2026-03-16T08:30:00.000Z");
    });

    it("skips maintenance windows during work", () => {
      const wcWithMaint: WorkCenter = {
        ...wc,
        data: {
          ...wc.data,
          maintenanceWindows: [
            {
              startDate: "2026-03-09T10:00:00.000Z",
              endDate: "2026-03-09T12:00:00.000Z",
            },
          ],
        },
      };
      // 180 min starting Mon 9AM: works 9-10 (60 min), maint 10-12, works 12-14 (120 min)
      const start = DateTime.fromISO("2026-03-09T09:00:00.000Z", {
        zone: "utc",
      });
      const end = calculateEndDate(start, 180, wcWithMaint);
      expect(end.toISO()).toBe("2026-03-09T14:00:00.000Z");
    });
  });
});

// ============================================================
// Reflow Service Tests
// ============================================================

describe("ReflowService", () => {
  const service = new ReflowService();

  describe("Scenario 1: Delay Cascade", () => {
    const result = service.reflow(scenario1);

    it("produces a valid schedule", () => {
      expect(result.valid).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it("keeps WO-001 (A) unchanged", () => {
      const woA = result.updatedWorkOrders.find((wo) => wo.docId === "wo-A")!;
      expect(woA.data.startDate).toBe("2026-03-09T08:00:00.000Z");
      expect(woA.data.endDate).toBe("2026-03-09T12:00:00.000Z");
    });

    it("pushes WO-002 (B) by 120 min", () => {
      const woB = result.updatedWorkOrders.find((wo) => wo.docId === "wo-B")!;
      expect(woB.data.startDate).toBe("2026-03-09T12:00:00.000Z");
      expect(woB.data.endDate).toBe("2026-03-09T14:00:00.000Z");
    });

    it("pushes WO-003 (C) by 120 min", () => {
      const woC = result.updatedWorkOrders.find((wo) => wo.docId === "wo-C")!;
      expect(woC.data.startDate).toBe("2026-03-09T14:00:00.000Z");
      expect(woC.data.endDate).toBe("2026-03-09T16:00:00.000Z");
    });

    it("reports 2 changes", () => {
      expect(result.changes).toHaveLength(2);
    });
  });

  describe("Scenario 2: Maintenance + Shift Boundary", () => {
    const result = service.reflow(scenario2);

    it("produces a valid schedule", () => {
      expect(result.valid).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it("adjusts WO-004 (D) end time for maintenance window", () => {
      const woD = result.updatedWorkOrders.find((wo) => wo.docId === "wo-D")!;
      // Starts 9AM, works 60 min until 10AM, maintenance 10-12, resumes 12, ends 14:00
      expect(woD.data.startDate).toBe("2026-03-09T09:00:00.000Z");
      expect(woD.data.endDate).toBe("2026-03-09T14:00:00.000Z");
    });

    it("adjusts WO-005 (E) to span shift boundary", () => {
      const woE = result.updatedWorkOrders.find((wo) => wo.docId === "wo-E")!;
      // Starts 3PM, works 120 min until 5PM, resumes Tue 8AM, works 60 min until 9AM
      expect(woE.data.startDate).toBe("2026-03-09T15:00:00.000Z");
      expect(woE.data.endDate).toBe("2026-03-10T09:00:00.000Z");
    });
  });

  describe("Scenario 3: Complex Multi-Constraint", () => {
    const result = service.reflow(scenario3);

    it("produces a valid schedule", () => {
      expect(result.valid).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it("keeps maintenance order immovable", () => {
      const woMaint = result.updatedWorkOrders.find(
        (wo) => wo.docId === "wo-MAINT"
      )!;
      expect(woMaint.data.startDate).toBe("2026-03-11T08:00:00.000Z");
      expect(woMaint.data.endDate).toBe("2026-03-11T10:00:00.000Z");
    });

    it("resolves cross-center dependency for WO-009 (I)", () => {
      const woI = result.updatedWorkOrders.find((wo) => wo.docId === "wo-I")!;
      // Must wait for both F (ends 10:00) and G (ends 12:00)
      // Starts at 12:00 on Line-3 (early shift 6-14), works 120 min → 14:00
      // Still needs 120 min → resumes Tue 6:00 → completes 8:00
      const start = DateTime.fromISO(woI.data.startDate, { zone: "utc" });
      expect(start.hour).toBe(12);
    });

    it("pushes WO-010 (J) past maintenance", () => {
      const woJ = result.updatedWorkOrders.find((wo) => wo.docId === "wo-J")!;
      expect(woJ.data.startDate).toBe("2026-03-11T10:00:00.000Z");
      expect(woJ.data.endDate).toBe("2026-03-11T14:00:00.000Z");
    });
  });

  describe("Edge Cases", () => {
    it("throws on circular dependencies", () => {
      const circularInput: ReflowInput = {
        workCenters: [makeStandardWorkCenter()],
        manufacturingOrders: [],
        workOrders: [
          {
            docId: "wo-X",
            docType: "workOrder",
            data: {
              workOrderNumber: "WO-X",
              manufacturingOrderId: "mo-1",
              workCenterId: "wc-test",
              startDate: "2026-03-09T08:00:00.000Z",
              endDate: "2026-03-09T10:00:00.000Z",
              durationMinutes: 120,
              isMaintenance: false,
              dependsOnWorkOrderIds: ["wo-Y"],
            },
          },
          {
            docId: "wo-Y",
            docType: "workOrder",
            data: {
              workOrderNumber: "WO-Y",
              manufacturingOrderId: "mo-1",
              workCenterId: "wc-test",
              startDate: "2026-03-09T10:00:00.000Z",
              endDate: "2026-03-09T12:00:00.000Z",
              durationMinutes: 120,
              isMaintenance: false,
              dependsOnWorkOrderIds: ["wo-X"],
            },
          },
        ],
      };

      expect(() => service.reflow(circularInput)).toThrow(
        /Circular dependency/
      );
    });

    it("handles empty work order list", () => {
      const emptyInput: ReflowInput = {
        workCenters: [makeStandardWorkCenter()],
        manufacturingOrders: [],
        workOrders: [],
      };
      const result = service.reflow(emptyInput);
      expect(result.valid).toBe(true);
      expect(result.updatedWorkOrders).toHaveLength(0);
    });

    it("handles single work order with no dependencies", () => {
      const singleInput: ReflowInput = {
        workCenters: [makeStandardWorkCenter()],
        manufacturingOrders: [],
        workOrders: [
          {
            docId: "wo-single",
            docType: "workOrder",
            data: {
              workOrderNumber: "WO-SINGLE",
              manufacturingOrderId: "mo-1",
              workCenterId: "wc-test",
              startDate: "2026-03-09T10:00:00.000Z",
              endDate: "2026-03-09T12:00:00.000Z",
              durationMinutes: 120,
              isMaintenance: false,
              dependsOnWorkOrderIds: [],
            },
          },
        ],
      };
      const result = service.reflow(singleInput);
      expect(result.valid).toBe(true);
      expect(result.changes).toHaveLength(0);
    });

    it("throws on unknown dependency reference", () => {
      const badDepInput: ReflowInput = {
        workCenters: [makeStandardWorkCenter()],
        manufacturingOrders: [],
        workOrders: [
          {
            docId: "wo-bad",
            docType: "workOrder",
            data: {
              workOrderNumber: "WO-BAD",
              manufacturingOrderId: "mo-1",
              workCenterId: "wc-test",
              startDate: "2026-03-09T08:00:00.000Z",
              endDate: "2026-03-09T10:00:00.000Z",
              durationMinutes: 120,
              isMaintenance: false,
              dependsOnWorkOrderIds: ["wo-nonexistent"],
            },
          },
        ],
      };
      expect(() => service.reflow(badDepInput)).toThrow(/unknown work order/);
    });

    it("handles multiple parents (fan-in dependency)", () => {
      const fanInInput: ReflowInput = {
        workCenters: [
          makeStandardWorkCenter("wc-1", "Line 1"),
          makeStandardWorkCenter("wc-2", "Line 2"),
        ],
        manufacturingOrders: [],
        workOrders: [
          {
            docId: "wo-p1",
            docType: "workOrder",
            data: {
              workOrderNumber: "WO-P1",
              manufacturingOrderId: "mo-1",
              workCenterId: "wc-1",
              startDate: "2026-03-09T08:00:00.000Z",
              endDate: "2026-03-09T10:00:00.000Z",
              durationMinutes: 120,
              isMaintenance: false,
              dependsOnWorkOrderIds: [],
            },
          },
          {
            docId: "wo-p2",
            docType: "workOrder",
            data: {
              workOrderNumber: "WO-P2",
              manufacturingOrderId: "mo-1",
              workCenterId: "wc-2",
              startDate: "2026-03-09T08:00:00.000Z",
              endDate: "2026-03-09T12:00:00.000Z",
              durationMinutes: 240,
              isMaintenance: false,
              dependsOnWorkOrderIds: [],
            },
          },
          {
            docId: "wo-child",
            docType: "workOrder",
            data: {
              workOrderNumber: "WO-CHILD",
              manufacturingOrderId: "mo-1",
              workCenterId: "wc-1",
              startDate: "2026-03-09T10:00:00.000Z",
              endDate: "2026-03-09T12:00:00.000Z",
              durationMinutes: 120,
              isMaintenance: false,
              dependsOnWorkOrderIds: ["wo-p1", "wo-p2"],
            },
          },
        ],
      };

      const result = service.reflow(fanInInput);
      expect(result.valid).toBe(true);

      const child = result.updatedWorkOrders.find(
        (wo) => wo.docId === "wo-child"
      )!;
      const childStart = DateTime.fromISO(child.data.startDate, {
        zone: "utc",
      });
      // Must wait for P2 which ends at 12:00
      expect(childStart.hour).toBeGreaterThanOrEqual(12);
    });
  });
});
