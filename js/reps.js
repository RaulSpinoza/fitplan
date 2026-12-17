// 1.5.0: rep analysis for run sessions with structured blocks (fitplan.plan/1.1). Pure functions.
// Work steps come from the plan; actual reps from watch laps (exact) or, as fallback, from the 30 s speed series (±30 s).
const WORK = ['interval', 'tempo', 'threshold', 'steady', 'race_pace'];
export const PACE_RE = /^\d{1,2}:[0-5]\d(\s*-\s*\d{1,2}:[0-5]\d)?$/;
const sec = p => { const [m, s] = p.trim().split(':').map(Number); return m * 60 + s; };
/** "4:20" → {lo:260,hi:260}; "4:15-4:25" → {lo:255,hi:265} (sec/km) */
export function parsePace(p) {
  if (typeof p !== 'string' || !PACE_RE.test(p.trim())) return null;
  const [a, b] = p.split('-').map(sec); return { lo: Math.min(a, b ?? a), hi: Math.max(a, b ?? a), txt: p.replace(/\s/g, '') };
}
export const fmtSec = s => { if (s == null || !isFinite(s)) return '–'; s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const fmtDur = s => s < 60 ? `${s}″` : `${Math.floor(s / 60)}′${s % 60 ? String(s % 60).padStart(2, '0') + '″' : ''}`;
const isWork = b => b && (WORK.includes(b.kind) || (!b.kind && b.reps && b.pace));
/** Planned work steps in order: [{dur_s|dist_m, pace:{lo,hi,txt}|null, rest_s, block}] */
export function workSteps(session) {
  const out = [];
  (session?.blocks || []).forEach((b, bi) => {
    if (!isWork(b)) return;
    const dur = b.duration_s ?? (b.duration_min ? b.duration_min * 60 : null), dist = b.distance_m ?? (b.distance_km ? b.distance_km * 1000 : null);
    if (!dur && !dist) return;
    const n = Math.max(1, Math.round(b.reps || 1)), pace = parsePace(b.pace);
    for (let i = 0; i < n; i++) out.push({ dur_s: dur || null, dist_m: dur ? null : dist, pace, rest_s: b.rest_s ?? (b.rest_min ? b.rest_min * 60 : null), bi });
  });
  return out;
}
const near = (a, b, tol) => Math.abs(a - b) <= Math.max(tol * b, 15);
// Laps with start offset (s). Activities imported before 1.5.0 have no t0 → cumulative timer time.
function lapsOf(act) {
  let t = 0;
  return (act.laps || []).map(l => { const r = { ...l, t0: l.t0 ?? t, dur: l.min * 60 }; t = r.t0 + r.dur; return r; });
}
function fromLaps(steps, laps) {
  const reps = []; let j = 0;
  for (let k = 0; k < laps.length && j < steps.length; k++) {
    const l = laps[k], st = steps[j];
    const ok = st.dur_s ? near(l.dur, st.dur_s, 0.1) : l.km && near(l.km * 1000, st.dist_m, 0.1);
    if (!ok || !l.km) continue;
    // equal work/rest lengths: take the faster of this lap and the next one as the rep
    const nx = laps[k + 1];
    if (nx && nx.km && st.dur_s && near(nx.dur, st.dur_s, 0.1) && nx.km / nx.dur > l.km / l.dur * 1.1 && !(steps[j + 1] && near(nx.dur, steps[j + 1].dur_s || -1, 0.1) && st.rest_s && !near(st.rest_s, st.dur_s, 0.1))) continue;
    reps.push({ step: j, t0: l.t0, t1: l.t0 + l.dur, pace: l.dur / l.km, km: l.km, dur: l.dur, avg_hr: l.avg_hr, max_hr: l.max_hr });
    j++;
    if (st.rest_s && laps[k + 1] && near(laps[k + 1].dur, st.rest_s, 0.15)) k++;   // skip the recovery lap
  }
  return reps;
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
function fromSeries(steps, act) {
  const v = act.spd30 || [], h = act.hr30 || [], taken = new Array(v.length).fill(false), reps = [];
  const order = steps.map((s, i) => i).sort((a, b) => (steps[b].dur_s || 0) - (steps[a].dur_s || 0));
  for (const i of order) {
    const st = steps[i], dur = st.dur_s || (st.pace ? st.dist_m * (st.pace.lo + st.pace.hi) / 2000 : null);
    if (!dur) continue;
    const L = Math.max(1, Math.round(dur / 30)), gap = Math.max(1, Math.round((st.rest_s || 60) / 60));
    let best = null;
    for (let a = 0; a + L <= v.length; a++) {
      let s = 0, ok = true;
      for (let k = a; k < a + L; k++) { if (taken[k] || v[k] == null) { ok = false; break; } s += v[k]; }
      if (ok && (!best || s / L > best.v)) best = { a, v: s / L };
    }
    if (!best) continue;
    for (let k = Math.max(0, best.a - gap); k < Math.min(v.length, best.a + L + gap); k++) taken[k] = true;
    const hh = h.slice(best.a, best.a + L).filter(x => x != null);
    reps.push({ step: i, t0: best.a * 30, t1: (best.a + L) * 30, pace: 1000 / best.v, km: Math.round(best.v * L * 30) / 1000, dur: L * 30,
      avg_hr: hh.length ? Math.round(mean(hh)) : null, max_hr: hh.length ? Math.max(...hh) : null });
  }
  return reps.sort((a, b) => a.t0 - b.t0).map((r, n) => ({ ...r, step: n }));
}
// Uneven rep: ≥ 60 s of full 30 s bins slower than 85 % of the rep's 75th-percentile speed (first bin = acceleration, ignored).
function evenness(r, act) {
  const v = act.spd30 || [], a = Math.ceil(r.t0 / 30) + 1, b = Math.floor(r.t1 / 30);
  const bins = []; for (let k = a; k < b; k++) if (v[k] != null) bins.push(v[k]);
  if (bins.length < 3) return {};
  const p75 = [...bins].sort((x, y) => x - y)[Math.floor(bins.length * 0.75)], fast = bins.filter(x => x >= 0.85 * p75);
  if ((bins.length - fast.length) * 30 < 60) return {};
  return { uneven: true, fast_pace_s: Math.round(1000 / mean(fast)), fast_s: fast.length * 30 };
}
/** Returns null when the session has no structured work steps or no run data. */
export function analyzeReps(session, acts) {
  if (!session || !['run', 'race'].includes(session.type)) return null;
  const steps = workSteps(session); if (!steps.length) return null;
  const act = acts.filter(a => a.type === 'run' && a.role !== 'warmup').sort((a, b) => b.moving_min - a.moving_min)[0];
  if (!act) return null;
  let reps = fromLaps(steps, lapsOf(act)), method = 'laps';
  if (reps.length < steps.length) { const d = fromSeries(steps, act); if (d.length > reps.length) { reps = d; method = 'detected'; } }
  if (!reps.length) return { method: 'none', planned: steps.length, found: 0, reps: [] };
  const out = reps.map((r, n) => {
    const st = steps[r.step] || {}, t = st.pace, p = Math.round(r.pace);
    const delta = t ? (p < t.lo ? p - t.lo : p > t.hi ? p - t.hi : 0) : null;
    return { n: n + 1, target: t?.txt || null, pace: fmtSec(p), pace_s: p, delta_s: delta, dur_s: Math.round(r.dur), km: Math.round(r.km * 100) / 100,
      avg_hr: r.avg_hr ?? null, max_hr: r.max_hr ?? null, ...evenness(r, act) };
  });
  const ps = out.map(r => r.pace_s), ds = out.filter(r => r.delta_s != null).map(r => r.delta_s);
  return { method, planned: steps.length, found: out.length, reps: out,
    avg_pace: fmtSec(mean(ps)), avg_delta_s: ds.length ? Math.round(mean(ds)) : null,
    best: fmtSec(Math.min(...ps)), fade_s: out.length > 1 ? ps[ps.length - 1] - ps[0] : null };
}
const sgn = d => d == null ? '' : d === 0 ? ' ✓' : ` ${d > 0 ? '+' : '−'}${Math.abs(d)}`;
/** One-line Markdown summary for the report. */
export function repsLine(x) {
  if (!x) return '';
  if (!x.found) return `Reps: none recognised (${x.planned} planned) – check laps/plan`;
  const r = x.reps.map(r => `${r.pace}${sgn(r.delta_s)}${r.uneven ? `⚠(${fmtSec(r.fast_pace_s)} for ${fmtDur(r.fast_s)}, then slowed)` : ''}`).join(', ');
  const hr = x.reps.filter(r => r.avg_hr).map(r => r.avg_hr);
  return `Reps (${x.method === 'laps' ? 'watch laps' : 'detected ±30 s'}, ${x.found}/${x.planned}): ${r} · avg ${x.avg_pace}${x.avg_delta_s != null ? ` (${x.avg_delta_s > 0 ? '+' : x.avg_delta_s < 0 ? '−' : '±'}${Math.abs(x.avg_delta_s)} s/km vs target)` : ''}`
    + `${x.fade_s != null ? ` · first→last ${x.fade_s >= 0 ? '+' : '−'}${Math.abs(x.fade_s)} s/km` : ''}${hr.length ? ` · rep HR ${Math.min(...hr) === Math.max(...hr) ? hr[0] : `${Math.min(...hr)}–${Math.max(...hr)}`}` : ''}`;
}
/** Compact plan text for run blocks, e.g. "WU 10′ · 4×4′ @4:20 (rest 3′) · CD 5′". */
export function planLine(session) {
  const ab = { warmup: 'WU', cooldown: 'CD', easy: 'easy', recovery: 'rec', strides: 'strides' };
  return (session.blocks || []).map(b => {
    const d = b.duration_s ? fmtDur(b.duration_s) : b.duration_min ? `${b.duration_min}′` : b.distance_m ? `${b.distance_m} m` : b.distance_km ? `${b.distance_km} km` : '';
    const k = ab[b.kind] || b.kind || '';
    return `${b.reps > 1 ? `${b.reps}×` : ''}${isWork(b) ? '' : k + ' '}${d}${isWork(b) && b.kind !== 'interval' ? ' ' + b.kind : ''}${b.pace ? ` @${b.pace}` : ''}${b.hr_zone ? ` Z${b.hr_zone}` : ''}${b.rest_s || b.rest_min ? ` (rest ${fmtDur(b.rest_s ?? b.rest_min * 60)})` : ''}`.trim();
  }).filter(Boolean).join(' · ');
}
