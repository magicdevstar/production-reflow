import { ReflowInput } from "../reflow/types";

/**
 * Scenario 2: Maintenance Window Conflict
 *
 * A work order is scheduled to start during a maintenance window.
 * The algorithm must push it past the maintenance block.
 * Additionally, a second order spans a shift boundary and must pause/resume.
 *
 * Work center: Line-2, Mon-Fri 8AM-5PM
 * Maintenance window: Monday 10AM-12PM (planned maintenance)
 *
 * Work orders:
 *   D: Mon 9:00 - Mon 12:00 (180 min) — will conflict with maintenance at 10AM
 *      Expected: works 9-10 (60 min), pauses for maintenance 10-12,
 *                resumes 12:00, completes at 14:00 (120 min remaining)
 *
 *   E: Mon 15:00 - Tue 9:00 (180 min) — spans shift boundary
 *      Expected: works 15:00-17:00 (120 min), pauses overnight,
 *                resumes Tue 8:00, completes Tue 9:00 (60 min remaining)
 */
export const scenario2: ReflowInput = {
  workCenters: [
    {
      docId: "wc-line2",
      docType: "workCenter",
      data: {
        name: "Extrusion Line 2",
        shifts: [
          { dayOfWeek: 1, startHour: 8, endHour: 17 },
          { dayOfWeek: 2, startHour: 8, endHour: 17 },
          { dayOfWeek: 3, startHour: 8, endHour: 17 },
          { dayOfWeek: 4, startHour: 8, endHour: 17 },
          { dayOfWeek: 5, startHour: 8, endHour: 17 },
        ],
        maintenanceWindows: [
          {
            startDate: "2026-03-09T10:00:00.000Z",
            endDate: "2026-03-09T12:00:00.000Z",
            reason: "Planned preventive maintenance",
          },
        ],
      },
    },
  ],

  workOrders: [
    {
      docId: "wo-D",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-004",
        manufacturingOrderId: "mo-2",
        workCenterId: "wc-line2",
        startDate: "2026-03-09T09:00:00.000Z",
        endDate: "2026-03-09T12:00:00.000Z", // Original (doesn't account for maintenance)
        durationMinutes: 180,
        isMaintenance: false,
        dependsOnWorkOrderIds: [],
      },
    },
    {
      docId: "wo-E",
      docType: "workOrder",
      data: {
        workOrderNumber: "WO-005",
        manufacturingOrderId: "mo-2",
        workCenterId: "wc-line2",
        startDate: "2026-03-09T15:00:00.000Z",
        endDate: "2026-03-09T18:00:00.000Z", // Original (doesn't account for shift end)
        durationMinutes: 180,
        isMaintenance: false,
        dependsOnWorkOrderIds: [],
      },
    },
  ],

  manufacturingOrders: [
    {
      docId: "mo-2",
      docType: "manufacturingOrder",
      data: {
        manufacturingOrderNumber: "MO-002",
        itemId: "pipe-100mm",
        quantity: 200,
        dueDate: "2026-03-13T17:00:00.000Z",
      },
    },
  ],
};
