# Production Schedule Reflow Engine

A TypeScript-based production schedule reflow system for manufacturing facilities. When disruptions occur (delays, machine breakdowns, maintenance), the system intelligently reschedules work orders while respecting all constraints.

## Quick Start

```bash
npm install
npm start        # Run all 3 scenarios
npm test         # Run automated test suite (31 tests)
```

## Algorithm Approach

The reflow engine uses a **greedy forward-scheduling** strategy built on a **DAG (Directed Acyclic Graph)** of work order dependencies:

### Step 1: Topological Sort
Work orders are sorted using **Kahn's algorithm** with cycle detection. Within the same dependency level, orders are prioritized by their original start date (earliest first) to minimize unnecessary displacement.

### Step 2: Greedy Forward Scheduling
Each work order is processed in topological order:
1. **Skip maintenance orders** — they are immovable anchors
2. **Compute earliest start** as the maximum of:
   - The work order's original start date
   - The latest end time of all parent dependencies
   - The latest end time of prior orders on the same work center (no overlaps)
3. **Snap to next workable time** — advances past non-shift hours and maintenance windows
4. **Calculate shift-aware end date** — walks through shift blocks, accumulating working minutes while skipping maintenance windows and non-shift hours

### Step 3: Validate & Report
The constraint checker verifies the final schedule against all hard constraints. Metrics (delay, utilization) are computed and a human-readable explanation is generated.

## Constraints Enforced

| Constraint | How It's Handled |
|---|---|
| **Dependencies** | Topological sort ensures parents complete before children. Multiple parents supported (fan-in). |
| **Work center conflicts** | Timeline tracking per work center prevents any overlap. |
| **Shift boundaries** | Work pauses at shift end and resumes at next shift start. Weekends are skipped. |
| **Maintenance windows** | Work pauses during maintenance blocks. Maintenance work orders cannot be moved. |

## Project Structure

```
src/
├── reflow/
│   ├── types.ts                # All TypeScript interfaces
│   ├── reflow.service.ts       # Main algorithm (DAG + greedy scheduler)
│   └── constraint-checker.ts   # Post-reflow validation
├── utils/
│   └── date-utils.ts           # Shift-aware date calculations (Luxon)
├── data/
│   ├── scenario1-delay-cascade.ts
│   ├── scenario2-maintenance.ts
│   └── scenario3-complex.ts
├── __tests__/
│   └── reflow.test.ts          # 31 tests (Vitest)
└── main.ts                     # Entry point — runs all scenarios
```

## Sample Scenarios

### Scenario 1: Delay Cascade
Three chained work orders (A → B → C) on the same line. A's duration increases from 120 to 240 minutes, pushing B and C each by 120 minutes.

### Scenario 2: Maintenance Window + Shift Boundary
- **WO-004**: Starts at 9AM, hits maintenance window at 10AM-12PM. Works 60 min, pauses, resumes at 12PM, completes at 2PM.
- **WO-005**: Starts at 3PM, shift ends 5PM. Works 120 min, pauses overnight, resumes 8AM next day, completes 9AM.

### Scenario 3: Complex Multi-Constraint
Two work centers with different shift schedules, cross-center dependencies, a maintenance window, and an immovable maintenance order — all interacting simultaneously.

## Test Coverage

31 tests covering:
- **Date utilities**: shift detection, maintenance window detection, next workable time, shift-aware end date calculation
- **Spec example**: 120 min starting Mon 4PM with Mon-Fri 8AM-5PM shifts → completes Tue 9AM
- **All 3 scenarios**: constraint validation, correct date calculations
- **Edge cases**: circular dependencies (throws), empty input, single order, unknown dependency references, fan-in (multiple parent) dependencies

## Design Decisions & Trade-offs

**Greedy vs. Optimization**: The algorithm uses greedy forward-scheduling (process in dependency order, place as early as possible). This guarantees a valid schedule in O(n·m) time (n orders, m shifts) but may not produce the globally optimal schedule. A constraint-programming solver (e.g., OR-Tools) would find better solutions but adds significant complexity.

**Topological sort with start-date priority**: Within the same dependency level, orders are processed by their original start date. This heuristic minimizes unnecessary displacement compared to arbitrary ordering.

**Shift-aware duration calculation**: Rather than minute-by-minute simulation, the algorithm walks through shift blocks and consumes available minutes in chunks, making it efficient even for multi-day orders.

## Known Limitations

- No backtracking — if an earlier placement would be globally better, the greedy approach won't find it
- Shift schedules are per-day-of-week (doesn't support holiday calendars or custom date-specific shifts)
- Due dates on manufacturing orders are tracked but not used as optimization targets

## Tech Stack

- **TypeScript** (strict mode)
- **Luxon** for date/time manipulation
- **Vitest** for testing
- **ts-node** for direct execution
