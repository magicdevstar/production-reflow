import { ReflowInput } from "../reflow/types";

/**
 * Scenario 3: Complex Multi-Constraint
 *
 * Multiple work centers, cross-center dependencies, maintenance windows,
 * and shift boundaries all interacting.
 *
 * Work Centers:
 *   Line-1: Mon-Fri 8AM-5PM, maintenance Wed 8AM-10AM
 *   Line-3: Mon-Fri 6AM-2PM (early shift)
 *
 * Work Orders:
 *   F: Line-3, Mon 6:00-10:00, 240 min (no deps)
 *   G: Line-1, Mon 8:00-12:00, 240 min (no deps)
 *   H: Line-1, Mon 12:00-16:00, 240 min (depends on G — same center, sequential)
 *   I: Line-3, Mon 10:00-14:00, 240 min (depends on F AND G — cross-center dep!)
 *   J: Line-1, Wed 8:00-12:00, 240 min (will hit maintenance window Wed 8-10AM)
 *   MAINT: Line-1, Wed 8:00-10:00, maintenance order (immovable)
 *
 * Expected outcomes:
 *   F: stays Mon 6:00-10:00 (no conflict)
 *   G: stays Mon 8:00-12:00 (no conflict)
 *   H: must wait for G → starts Mon 12:00, ends 16:00
 *   I: must wait for BOTH F (ends 10:00) AND G (ends 12:00)
 *      → starts Mon 12:00 on Line-3, but shift ends at 14:00 (only 120 min)
 *      → resumes Tue 6:00, completes Tue 8:00
 *   J: conflicts with maintenance Wed 8-10AM
 *      → starts Wed 10:00, works 10-17 (420 min but only needs 240)
 *      → completes Wed 14:00
 */
export const scenario3: ReflowInput = {
  workCenters: [
    {
      docId: "wc-line1",
      docType: "workCenter",
      data: {
        name: "Extrusion Line 1",
        shifts: [
          { dayOfWeek: 1, startHour: 8, endHour: 17 },
          { dayOfWeek: 2, startHour: 8, endHour: 17 },
          { dayOfWeek: 3, startHour: 8, endHour: 17 },
          { dayOfWeek: 4, startHour: 8, endHour: 17 },
          { dayOfWeek: 5, startHour: 8, endHour: 17 },
        ],
        maintenanceWindows: [
          {
            startDate: "2026-03-11T08:00:00.000Z", // Wednesday
            endDate: "2026-03-11T10:00:00.000Z",
            reason: "Weekly die cleaning",
          },
        ],
      },
    },
    {
      docId: "wc-line3",
      docType: "workCenter",
      data: {
        name: "Extrusion Line 3",
        shifts: [
          // Early shift: Mon-Fri 6AM-2PM
          { dayOfWeek: 1, startHour: 6, endHour: 14 },
          { dayOfWeek: 2, startHour: 6, endHour: 14 },
          { dayOfWeek: 3, startHour: 6, endHour: 14 },
          { dayOfWeek: 4, startHour: 6, endHour: 14 },
          { dayOfWeek: 5, startHour: 6, endHour: 14 },
        ],
        maintenanceWindows: [],
      },
    },
  ],

  workOrders: [
    {
      docId: "wo-F",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-006",
        manufacturingOrderId: "mo-3",
        workCenterId: "wc-line3",
        startDate: "2026-03-09T06:00:00.000Z",
        endDate: "2026-03-09T10:00:00.000Z",
        durationMinutes: 240,
        isMaintenance: false,
        dependsOnWorkOrderIds: [],
      },
    },
    {
      docId: "wo-G",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-007",
        manufacturingOrderId: "mo-3",
        workCenterId: "wc-line1",
        startDate: "2026-03-09T08:00:00.000Z",
        endDate: "2026-03-09T12:00:00.000Z",
        durationMinutes: 240,
        isMaintenance: false,
        dependsOnWorkOrderIds: [],
      },
    },
    {
      docId: "wo-H",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-008",
        manufacturingOrderId: "mo-3",
        workCenterId: "wc-line1",
        startDate: "2026-03-09T12:00:00.000Z",
        endDate: "2026-03-09T16:00:00.000Z",
        durationMinutes: 240,
        isMaintenance: false,
        dependsOnWorkOrderIds: ["wo-G"],
      },
    },
    {
      docId: "wo-I",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-009",
        manufacturingOrderId: "mo-4",
        workCenterId: "wc-line3",
        startDate: "2026-03-09T10:00:00.000Z",
        endDate: "2026-03-09T14:00:00.000Z",
        durationMinutes: 240,
        isMaintenance: false,
        dependsOnWorkOrderIds: ["wo-F", "wo-G"], // Cross-center: depends on both lines
      },
    },
    // Maintenance order — immovable
    {
      docId: "wo-MAINT",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-MAINT-01",
        manufacturingOrderId: "mo-maint",
        workCenterId: "wc-line1",
        startDate: "2026-03-11T08:00:00.000Z",
        endDate: "2026-03-11T10:00:00.000Z",
        durationMinutes: 120,
        isMaintenance: true,
        dependsOnWorkOrderIds: [],
      },
    },
    {
      docId: "wo-J",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-010",
        manufacturingOrderId: "mo-3",
        workCenterId: "wc-line1",
        startDate: "2026-03-11T08:00:00.000Z", // Conflicts with maintenance!
        endDate: "2026-03-11T12:00:00.000Z",
        durationMinutes: 240,
        isMaintenance: false,
        dependsOnWorkOrderIds: [],
      },
    },
  ],

  manufacturingOrders: [
    {
      docId: "mo-3",
      docType: "manufacturingOrder",
      data: {
        manufacturingOrderNumber: "MO-003",
        itemId: "pipe-75mm",
        quantity: 300,
        dueDate: "2026-03-20T17:00:00.000Z",
      },
    },
    {
      docId: "mo-4",
      docType: "manufacturingOrder",
      data: {
        manufacturingOrderNumber: "MO-004",
        itemId: "pipe-25mm",
        quantity: 1000,
        dueDate: "2026-03-20T17:00:00.000Z",
      },
    },
    {
      docId: "mo-maint",
      docType: "manufacturingOrder",
      data: {
        manufacturingOrderNumber: "MO-MAINT",
        itemId: "maintenance",
        quantity: 1,
        dueDate: "2026-03-11T10:00:00.000Z",
      },
    },
  ],
};
