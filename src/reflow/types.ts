// ============================================================
// Core Data Structures - matches the assessment spec exactly
// ============================================================

export interface Shift {
  dayOfWeek: number;       // 0-6, Sunday = 0
  startHour: number;       // 0-23
  endHour: number;         // 0-23
}

export interface MaintenanceWindow {
  startDate: string;       // ISO date string
  endDate: string;         // ISO date string
  reason?: string;
}

export interface WorkCenter {
  docId: string;
  docType: "workCenter";
  data: {
    name: string;
    shifts: Shift[];
    maintenanceWindows: MaintenanceWindow[];
  };
}

export interface WorkOrder {
  docId: string;
  docType: "workOrder";
  data: {
    workOrderNumber: string;
    manufacturingOrderId: string;
    workCenterId: string;
    startDate: string;
    endDate: string;
    durationMinutes: number;
    isMaintenance: boolean;
    dependsOnWorkOrderIds: string[];
    // @upgrade: Add setupTimeMinutes?: number — setup time before production starts,
    // counted as working time within shifts. The reflow algorithm would add this
    // to the effective duration when calculating end dates.
  };
}

export interface ManufacturingOrder {
  docId: string;
  docType: "manufacturingOrder";
  data: {
    manufacturingOrderNumber: string;
    itemId: string;
    quantity: number;
    dueDate: string;
  };
}

// ============================================================
// Reflow Input / Output
// ============================================================

export interface ReflowInput {
  workOrders: WorkOrder[];
  workCenters: WorkCenter[];
  manufacturingOrders: ManufacturingOrder[];
}

export interface ScheduleChange {
  workOrderId: string;
  workOrderNumber: string;
  oldStartDate: string;
  oldEndDate: string;
  newStartDate: string;
  newEndDate: string;
  deltaMinutes: number;    // how much the start shifted
  reasons: string[];       // why it changed
}

export interface ReflowResult {
  updatedWorkOrders: WorkOrder[];
  changes: ScheduleChange[];
  explanation: string;
  metrics: ReflowMetrics;
  valid: boolean;
  violations: ConstraintViolation[];
}

// ============================================================
// Constraint Validation
// ============================================================

export type ViolationType =
  | "WORK_CENTER_OVERLAP"
  | "DEPENDENCY_VIOLATION"
  | "OUTSIDE_SHIFT"
  | "MAINTENANCE_CONFLICT"
  | "CIRCULAR_DEPENDENCY";

export interface ConstraintViolation {
  type: ViolationType;
  workOrderIds: string[];
  message: string;
}

// ============================================================
// Metrics (bonus)
// ============================================================

export interface ReflowMetrics {
  totalDelayMinutes: number;          // Σ (new_end - original_end)
  workOrdersAffected: number;
  workOrdersUnchanged: number;
  utilizationByWorkCenter: Record<string, number>; // workCenterId → ratio
}
