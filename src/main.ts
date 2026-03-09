import { DateTime } from "luxon";
import { ReflowService } from "./reflow/reflow.service";
import { ReflowInput, ReflowResult } from "./reflow/types";
import { scenario1 } from "./data/scenario1-delay-cascade";
import { scenario2 } from "./data/scenario2-maintenance";
import { scenario3 } from "./data/scenario3-complex";

// ============================================================
// Formatting helpers
// ============================================================

function formatDate(iso: string): string {
  const dt = DateTime.fromISO(iso, { zone: "utc" });
  return dt.toFormat("EEE MMM dd HH:mm");
}

function printSeparator(char = "=", length = 70): void {
  console.log(char.repeat(length));
}

function printScenarioHeader(name: string, description: string): void {
  console.log("\n");
  printSeparator();
  console.log(`  SCENARIO: ${name}`);
  console.log(`  ${description}`);
  printSeparator();
}

function printResult(input: ReflowInput, result: ReflowResult): void {
  // Before / After comparison
  console.log("\n  SCHEDULE COMPARISON:");
  console.log(
    "  " + "-".repeat(66)
  );
  console.log(
    `  ${"WO#".padEnd(14)} ${"Work Center".padEnd(18)} ${"BEFORE".padEnd(30)} AFTER`
  );
  console.log(
    "  " + "-".repeat(66)
  );

  const originalMap = new Map(input.workOrders.map((wo) => [wo.docId, wo]));

  for (const wo of result.updatedWorkOrders) {
    const orig = originalMap.get(wo.docId)!;
    const before = `${formatDate(orig.data.startDate)} → ${formatDate(orig.data.endDate)}`;
    const after = `${formatDate(wo.data.startDate)} → ${formatDate(wo.data.endDate)}`;

    const changed =
      orig.data.startDate !== wo.data.startDate ||
      orig.data.endDate !== wo.data.endDate;
    const marker = changed ? " *" : "";
    const maintMarker = wo.data.isMaintenance ? " [MAINT]" : "";

    console.log(
      `  ${wo.data.workOrderNumber.padEnd(14)} ${(getWcName(input, wo.data.workCenterId)).padEnd(18)} ${before.padEnd(30)} ${after}${marker}${maintMarker}`
    );
  }

  // Changes summary
  if (result.changes.length > 0) {
    console.log("\n  CHANGES:");
    for (const change of result.changes) {
      const startMoved = change.oldStartDate !== change.newStartDate;
      const endMoved = change.oldEndDate !== change.newEndDate;
      const direction = change.deltaMinutes > 0 ? "+" : "";
      const label = startMoved ? "shifted" : endMoved ? "end extended by" : "adjusted";
      console.log(
        `    ${change.workOrderNumber}: ${label} ${direction}${change.deltaMinutes} min`
      );
      for (const reason of change.reasons) {
        console.log(`      -> ${reason}`);
      }
    }
  } else {
    console.log("\n  No changes necessary.");
  }

  // Validation
  console.log(
    `\n  VALIDATION: ${result.valid ? "PASS - All constraints satisfied" : "FAIL"}`
  );
  if (!result.valid) {
    for (const v of result.violations) {
      console.log(`    [${v.type}] ${v.message}`);
    }
  }

  // Metrics
  console.log("\n  METRICS:");
  console.log(`    Total delay introduced: ${result.metrics.totalDelayMinutes} min`);
  console.log(`    Work orders affected: ${result.metrics.workOrdersAffected}`);
  console.log(`    Work orders unchanged: ${result.metrics.workOrdersUnchanged}`);
  console.log("    Utilization by work center:");
  for (const [wcId, util] of Object.entries(
    result.metrics.utilizationByWorkCenter
  )) {
    const wcName = getWcName(input, wcId);
    console.log(`      ${wcName}: ${(util * 100).toFixed(1)}%`);
  }

  // Full explanation
  console.log("\n  EXPLANATION:");
  for (const line of result.explanation.split("\n")) {
    console.log(`    ${line}`);
  }
}

function getWcName(input: ReflowInput, wcId: string): string {
  return input.workCenters.find((wc) => wc.docId === wcId)?.data.name || wcId;
}

// ============================================================
// Run all scenarios
// ============================================================

function main(): void {
  const service = new ReflowService();

  console.log("\n  PRODUCTION SCHEDULE REFLOW ENGINE");
  console.log("  ================================\n");

  // Scenario 1
  printScenarioHeader(
    "Delay Cascade",
    "Work order A delayed (120→240 min), cascading to B and C"
  );
  try {
    const result1 = service.reflow(scenario1);
    printResult(scenario1, result1);
  } catch (err: unknown) {
    console.error(`  ERROR: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Scenario 2
  printScenarioHeader(
    "Maintenance Window + Shift Boundary",
    "Order D hits maintenance window; Order E spans shift boundary"
  );
  try {
    const result2 = service.reflow(scenario2);
    printResult(scenario2, result2);
  } catch (err: unknown) {
    console.error(`  ERROR: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Scenario 3
  printScenarioHeader(
    "Complex Multi-Constraint",
    "Cross-center deps, maintenance, shift boundaries, immovable orders"
  );
  try {
    const result3 = service.reflow(scenario3);
    printResult(scenario3, result3);
  } catch (err: unknown) {
    console.error(`  ERROR: ${err instanceof Error ? err.message : String(err)}`);
  }

  printSeparator();
  console.log("  Reflow complete.\n");
}

main();
