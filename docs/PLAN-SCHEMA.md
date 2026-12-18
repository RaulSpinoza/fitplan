# FitPlan plan schema – fitplan.plan/1.1

1.1 = 1.0 plus **structured run blocks**. FitPlan 1.5.0+ accepts both 1.0 and 1.1; the block rules below
are only validated for 1.1 plans, on sessions of type `run` or `race`.

## Plan
```json
{ "schema": "fitplan.plan/1.1", "plan_version": 7, "valid_from": "2027-01-04",
  "rationale": "…", "athlete": { "hr_max": 168, "hr_rest": 46, "zones": [117,130,142,154] },
  "phases": [ … ], "races": [ … ], "sessions": [ … ] }
```
Unchanged from 1.0: session `id` = `"<date>-<slot>"`, `type` = run|bike|strength|ocr|mobility|rest|race|other, `title`,
`duration_min`, `distance_km`, `target {hr_zone, pace_min_km, rpe}`, `notes`, `blocks` (strength/OCR blocks free-form as before).

## Run blocks (1.1)
Every part of a run session is one block, in order.

| Field | Type | Meaning |
|---|---|---|
| `kind` | warmup · cooldown · easy · recovery · strides · interval · tempo · threshold · steady · race_pace | role of the block |
| `reps` | integer ≥ 1 | intervals: number of repetitions |
| `duration_s` / `distance_m` | number | intervals: length **of one rep** (time or distance) |
| `duration_min` / `distance_km` | number | continuous blocks (warm-up, tempo, …) |
| `pace` | `"m:ss"` or `"m:ss-m:ss"` (min/km) | target pace; a range = acceptable band |
| `rest_s` | number | intervals: recovery between reps |
| `hr_zone` | 1–5 | optional HR target |
| `note` | string | optional cue |

Work blocks (analysed for pace): `interval`, `tempo`, `threshold`, `steady`, `race_pace`. An interval needs
`duration_s` or `distance_m`; tempo/threshold/steady/race_pace need a duration or distance.

### Examples
```json
{ "id": "2027-01-06-1", "date": "2027-01-06", "slot": 1, "type": "run", "subtype": "street",
  "title": "Intervals 4×4′", "duration_min": 40, "target": { "hr_zone": 4 },
  "blocks": [
    { "kind": "warmup",   "duration_min": 10, "hr_zone": 2 },
    { "kind": "interval", "reps": 4, "duration_s": 240, "pace": "4:20", "rest_s": 180 },
    { "kind": "cooldown", "duration_min": 5, "hr_zone": 1 } ] }
```
```json
"blocks": [ { "kind": "warmup", "duration_min": 12 },
            { "kind": "threshold", "duration_min": 20, "pace": "4:35-4:45" },
            { "kind": "cooldown", "duration_min": 8 } ]
```
```json
"blocks": [ { "kind": "warmup", "duration_min": 10 },
            { "kind": "interval", "reps": 6, "distance_m": 800, "pace": "4:05", "rest_s": 120 },
            { "kind": "cooldown", "duration_min": 10 } ]
```

## How FitPlan measures reps
1. **Watch laps** (exact): laps are aligned in order with the whole plan (warm-up → rep → rest → … → cool-down),
   duration/distance ±10 %. A lap only counts as a rep if it is ≥ 8 % faster than the median lap. Reps without a lap
   are reported as "not done". Outdoor Apple Watch custom workouts record one lap per step; on the treadmill, mark
   each split on the watch.
2. **Detected** (fallback, only if no rep is found in the laps, ±30 s): fastest windows of the planned rep length in the
   30 s speed series, outside the planned warm-up, and only if ≥ 8 % faster than the warm-up (or within 30 s/km of target).

The progress report (fitplan.progress/1.1) shows per rep: pace, deviation from target (s/km), HR, and ⚠ when a rep
slowed down inside the lap (≥ 60 s more than 15 % slower), plus average deviation and first→last fade.
