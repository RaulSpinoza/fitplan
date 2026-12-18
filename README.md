# FitPlan

Personal training planner PWA (Spartan 2027 season). All data stays on the device (IndexedDB).

## Deploy (GitHub Pages)
Upload all files to the repo root (keep `js/` and `icons/`). Settings → Pages → Deploy from branch `main` / root.

## Update
Change files, bump `VERSION` in `sw.js`, commit. The app shows "New version available".

## Working with Copilot
Start each session by attaching `fitplan-source.txt` (see docs/SOURCE-PRESERVATION.md).

## Changelog
- 1.5.2: rep analysis aligns watch laps with the whole planned run (warm-up → rep → rest → … → cool-down); a warm-up lap can no longer count as a rep; laps are kept as soon as one rep is found and missing reps are reported as “not done” (table, report, Trends) instead of being filled by detection; detection without laps ignores the planned warm-up and only accepts sections clearly faster than easy running; warm-up/cool-down actuals shown; missing reps → auto status “modified”.
- 1.5.1: session card shows run blocks one per line and, once a run is linked, a target-vs-actual table per rep (Δ s/km colour-coded, ⚠ uneven reps, avg deviation, fade). Trends: new “Interval execution” card (avg deviation per session). Tap any Trends chart to read the exact values of the nearest day/week (snaps to dots on the aerobic-marker and interval charts).
- 1.5.0: plan schema fitplan.plan/1.1 (structured run blocks: kind, reps, duration/distance per rep, pace target, rest – validated; 1.0 still accepted, see docs/PLAN-SCHEMA.md). Progress report 1.1: planned blocks + per-rep pace/HR vs. target from watch laps (fallback: detected from 30 s speed, ±30 s), ⚠ for reps that slow down inside the lap, avg deviation and first→last fade. Copilot prompt asks to adjust target paces. Laps store their start offset; 30 s series stored per time bin.
- 1.4.1: aerobic-marker fix – block pace from the per-second speed field (fallback: distance between block ends ÷ real time); ≤1.4.0 measured pace ~4–6 % too slow. Import: “Update” option recalculates an already imported workout (keeps session link/status).
- 1.4.0: sleep hours with decimals (7.5, 7,5, 7:30); swap today's workout with a future one (⇄, undo, shown in Today/Week, reported to Copilot); default FIT folder in Settings (browsers with File System Access API; iOS shows Favorites tip).
- 1.3.1: daily check-in without sleep quality; header no longer rendered as GPU layer (blur fix); zoom blocked (viewport + pinch/double-tap guard).
- 1.3.0-M4: Trends tab (4/12/26 weeks): weekly hours by zone vs. planned, run km & D+, TRIMP acute/chronic + ACWR band, aerobic marker (easy pace at Z2 HR), pain / resting HR / sleep, weekly table, 4-week vs. previous 4-week KPIs. Settings moved to ⚙️ in the header. Countdown card links to Races.
- 1.2.0-M3: daily check-in (RPE, sleep, energy, resting HR, pain map, note); Report tab with progress.md / progress.json (fitplan.progress/1.0), copy prompt + report for Copilot, pain flags, ACWR load ratio.
- 1.1.0-M2: RunGap FIT import, time-in-zone, TRIMP, aerobic marker, auto-matching (warm-up rule), auto status, reassign/delete workouts, weekly actuals.
- 1.0.1-M1: header blur fix; backup share sheet fix; backup banner refresh.
- 1.0.0-M1: plan import, Today / Week / Races, status + notes, backup/restore.
