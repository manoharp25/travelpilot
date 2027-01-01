# TravelPilot — Intelligent Trip Planning & Disruption Management Agent

> Most travel apps handle individual bookings well—**TravelPilot continuously reasons across your entire itinerary when delays, weather, closures, or budget cuts strike.**

Built for the Agentic AI Hackathon on a **100% free, open stack** (works immediately with **Zero API keys** and optionally upgrades with a free **Gemini 2.5 Flash** key).

## Standout Features
- **Live Disruption Lab ("Break My Trip")**: Trigger realistic chaos (*Flight Delayed +3h*, *Heavy Rainstorm*, *Venue Closed*, *Budget Cut -20%*, *Transit Strike*) in one click.
- **Git-Style What-If Diff Preview**: Inspect every downstream shift, swap, cost delta, route km delta, and health score change *before* applying—with full **Undo**.
- **Real Spatial Clustering & 2-opt TSP Route Optimizer**: Plots numbered routes on live **OpenStreetMap/Leaflet** against a dashed naive baseline to prove exact km and minutes saved.
- **Continuous Conflict Auditor**: Detects overlapping slots, tight transfers, closed weekdays, opening-hour violations, weather exposure, and budget overruns.
- **Pre-Warmed Plan B Backup Matrix**: Every major activity is paired with a geo-nearby, opening-hours-compatible fallback ready for 1-click live swap.
- **Grounded Tool-Calling Copilot**: Natural-language Q&A backed by live trip tools (*"What should I do tomorrow morning?"*, *"Which activities are close to my hotel?"*, *"Can I fit a museum into today's schedule?"*, *"What happens if this booking is cancelled?"*).
- **Transparent Agent Execution Trace**: Inspect every sub-agent step (`ConstraintParser`, `WeatherSentinel`, `GeoClusterer`, `RouteOptimizer`, `HoursAuditor`, `BackupMatcher`, `DisruptionSolver`, `BudgetReconciler`).
- **LinkedIn Snapshot Card Export**: One-click PNG summary card rendered via HTML5 Canvas.

## Run Locally
```bash
npm install
npm run dev
```

See [3_DAY_PLAN.md](./3_DAY_PLAN.md) for the Day 1–3 build split and LinkedIn launch strategy.
