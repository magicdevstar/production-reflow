import { ReflowInput } from "../reflow/types";

/**
 * Scenario 1: Delay Cascade
 *
 * Three chained work orders on the same extrusion line: A → B → C
 * Work order A has been delayed (its duration increased from 120 to 240 min),
 * which should cascade into B and C being pushed later.
 *
 * Work center: Line-1, Mon-Fri 8AM-5PM (540 min/day)
 * Timeline (original):
 *   A: Mon 8:00 - Mon 10:00 (120 min)
 *   B: Mon 10:00 - Mon 12:00 (120 min) — depends on A
 *   C: Mon 12:00 - Mon 14:00 (120 min) — depends on B
 *
 * After delay (A now takes 240 min):
 *   A: Mon 8:00 - Mon 12:00 (240 min)
 *   B: Mon 12:00 - Mon 14:00 (120 min) — pushed 2 hours
 *   C: Mon 14:00 - Mon 16:00 (120 min) — pushed 2 hours
 */
export const scenario1: ReflowInput = {
  workCenters: [
    {
      docId: "wc-line1",
      docType: "workCenter",
      data: {
        name: "Extrusion Line 1",
        shifts: [
          // Monday through Friday, 8AM-5PM
          { dayOfWeek: 1, startHour: 8, endHour: 17 },
          { dayOfWeek: 2, startHour: 8, endHour: 17 },
          { dayOfWeek: 3, startHour: 8, endHour: 17 },
          { dayOfWeek: 4, startHour: 8, endHour: 17 },
          { dayOfWeek: 5, startHour: 8, endHour: 17 },
        ],
        maintenanceWindows: [],
      },
    },
  ],

  workOrders: [
    {
      docId: "wo-A",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-001",
        manufacturingOrderId: "mo-1",
        workCenterId: "wc-line1",
        startDate: "2026-03-09T08:00:00.000Z", // Monday
        endDate: "2026-03-09T12:00:00.000Z",   // Originally 2h, now delayed to 4h
        durationMinutes: 240, // <-- DELAYED: was 120, now 240
        isMaintenance: false,
        dependsOnWorkOrderIds: [],
      },
    },
    {
      docId: "wo-B",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-002",
        manufacturingOrderId: "mo-1",
        workCenterId: "wc-line1",
        startDate: "2026-03-09T10:00:00.000Z", // Original start (before delay)
        endDate: "2026-03-09T12:00:00.000Z",
        durationMinutes: 120,
        isMaintenance: false,
        dependsOnWorkOrderIds: ["wo-A"],
      },
    },
    {
      docId: "wo-C",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-003",
        manufacturingOrderId: "mo-1",
        workCenterId: "wc-line1",
        startDate: "2026-03-09T12:00:00.000Z", // Original start
        endDate: "2026-03-09T14:00:00.000Z",
        durationMinutes: 120,
        isMaintenance: false,
        dependsOnWorkOrderIds: ["wo-B"],
      },
    },
  ],

  manufacturingOrders: [
    {
      docId: "mo-1",
      docType: "manufacturingOrder",
      data: {
        manufacturingOrderNumber: "MO-001",
        itemId: "pipe-50mm",
        quantity: 500,
        dueDate: "2026-03-13T17:00:00.000Z",
      },
    },
  ],
};
