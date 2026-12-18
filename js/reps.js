// 1.5.0/1.5.2: rep analysis for run sessions with structured blocks (fitplan.plan/1.1). Pure functions.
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
const PART = ['warmup', 'cooldown', 'easy', 'recovery', 'strides'];
/** 1.5.2: the whole planned run as an ordered list of segments: warm-up, rep, rest, rep, …, cool-down. */
export function planSegments(session) {
  const seg = []; let w = 0;
  (session?.blocks || []).forEach(b => {
    const dur = b.duration_s ?? (b.duration_min ? b.duration_min * 60 : null), dist = b.distance_m ?? (b.distance_km ? b.distance_km * 1000 : null);
    if (isWork(b)) {
      if (!dur && !dist) return;
      const n = Math.max(1, Math.round(b.reps || 1)), rest = b.rest_s ?? (b.rest_min ? b.rest_min * 60 : null);
      for (let i = 0; i < n; i++) {
        seg.push({ role: 'work', step: w++, dur_s: dur || null, dist_m: dur ? null : dist });
        if (rest && i < n - 1) seg.push({ role: 'rest', dur_s: rest });
      }
    } else if (PART.includes(b.kind) && (dur || dist)) seg.push({ role: 'part', kind: b.kind, dur_s: dur || null, dist_m: dur ? null : dist, hr_zone: b.hr_zone ?? null });
  });
  return seg;
}
const lapFits = (l, g) => g.dur_s ? near(l.dur, g.dur_s, 0.1) : !!(l.km && g.dist_m && near(l.km * 1000, g.dist_m, 0.1));
/** Align watch laps in order with the planned segments. Segments that get no lap are "not done". */
function fromLaps(session, act) {
  const segs = planSegments(session), laps = lapsOf(act).filter(l => l.dur > 0);
  const sp = laps.filter(l => l.km).map(l => l.km * 1000 / l.dur).sort((x, y) => x - y);
  const ref = sp.length ? sp[sp.length >> 1] : 0;              // median lap speed = easy reference
  // a lap may be a rep only if it is clearly faster than the easy laps (stops a warm-up lap from counting as a rep)
  const fastEnough = l => l.km && sp.length > 1 && l.km * 1000 / l.dur >= ref * 1.08;
  const hit = new Map(), used = new Set(); let j = 0;
  laps.forEach((l, li) => {
    let m = -1;
    for (let k = j; k < segs.length; k++) if (lapFits(l, segs[k]) && (segs[k].role !== 'work' || fastEnough(l))) { m = k; break; }
    if (m < 0) return;
    hit.set(m, li); used.add(li); j = m + 1;
  });
  // warm-up / cool-down of a different length: all unmatched laps before the first rep / after the last rep or rest
  const wIdx = segs.map((g, k) => g.role === 'work' ? k : -1).filter(k => k >= 0), firstW = wIdx[0], lastW = wIdx[wIdx.length - 1];
  const hitW = [...hit].filter(([k]) => segs[k].role === 'work').map(([, li]) => li);
  const lastHit = Math.max(-1, ...[...hit].filter(([k]) => segs[k].role !== 'part').map(([, li]) => li));
  const merge = idx => { const ls = idx.map(i => laps[i]); if (!ls.length) return null; const d = ls.reduce((t, l) => t + l.dur, 0), km = ls.reduce((t, l) => t + (l.km || 0), 0);
    const hw = ls.filter(l => l.avg_hr); return { t0: ls[0].t0, dur: d, km: km || null, avg_hr: hw.length ? Math.round(hw.reduce((t, l) => t + l.avg_hr * l.dur, 0) / hw.reduce((t, l) => t + l.dur, 0)) : null }; };
  const free = laps.map((_, i) => i).filter(i => !used.has(i));
  const lapAt = k => {
    if (hit.has(k)) return laps[hit.get(k)];
    if (segs[k].role !== 'part' || !hitW.length) return null;
    if (k < firstW) return merge(free.filter(i => i < Math.min(...hitW)));
    if (k > lastW) return merge(free.filter(i => i > lastHit));
    return null;
  };
  const reps = [], parts = [];
  segs.forEach((g, k) => {
    const l = lapAt(k);
    if (g.role === 'work') reps.push(l ? { step: g.step, t0: l.t0, t1: l.t0 + l.dur, pace: l.dur / l.km, km: l.km, dur: l.dur, avg_hr: l.avg_hr, max_hr: l.max_hr }
      : { step: g.step, missing: true });
    else if (g.role === 'part') parts.push({ kind: g.kind, planned_s: g.dur_s, planned_m: g.dist_m, hr_zone: g.hr_zone,
      ...(l ? { dur_s: Math.round(l.dur), km: l.km, pace: l.km ? fmtSec(l.dur / l.km) : null, avg_hr: l.avg_hr ?? null } : { missing: true }) });
  });
  return { reps, parts, done: reps.filter(r => !r.missing).length };
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
/** Fallback without laps: fastest windows of the planned rep length, but only if they are really faster than easy running. */
function fromSeries(session, steps, act) {
  const v = act.spd30 || [], h = act.hr30 || [], taken = new Array(v.length).fill(false), reps = [];
  const blocks = session.blocks || [], fw = blocks.findIndex(isWork);
  const wu = blocks.slice(0, fw < 0 ? 0 : fw).reduce((t, b) => t + (b.duration_s ?? (b.duration_min || 0) * 60), 0);
  const skip = Math.floor(wu * 0.8 / 30);                       // planned warm-up time is never a rep
  for (let k = 0; k < Math.min(skip, v.length); k++) taken[k] = true;
  const wuBins = v.slice(0, Math.floor(wu / 30)).filter(x => x != null), all = v.filter(x => x != null).sort((x, y) => x - y);
  const ref = wuBins.length >= 4 ? mean(wuBins) : all.length ? all[Math.floor(all.length * 0.25)] : 0;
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
    const okPace = best && ((ref && best.v >= ref * 1.08) || (st.pace && 1000 / best.v <= st.pace.hi + 30));
    if (!okPace) continue;
    for (let k = Math.max(0, best.a - gap); k < Math.min(v.length, best.a + L + gap); k++) taken[k] = true;
    const hh = h.slice(best.a, best.a + L).filter(x => x != null);
    reps.push({ t0: best.a * 30, t1: (best.a + L) * 30, pace: 1000 / best.v, km: Math.round(best.v * L * 30) / 1000, dur: L * 30,
      avg_hr: hh.length ? Math.round(mean(hh)) : null, max_hr: hh.length ? Math.max(...hh) : null });
  }
  // detected reps are placed in time order on the first planned steps; the rest is "not done"
  const got = reps.sort((a, b) => a.t0 - b.t0);
  return steps.map((s, i) => got[i] ? { ...got[i], step: i } : { step: i, missing: true });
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
/** Returns null when the session has no structured work steps or no run data.
 *  1.5.2: laps are kept as soon as one rep is found in them; reps not done are listed as missing (not filled by detection). */
export function analyzeReps(session, acts) {
  if (!session || !['run', 'race'].includes(session.type)) return null;
  const steps = workSteps(session); if (!steps.length) return null;
  const act = acts.filter(a => a.type === 'run' && a.role !== 'warmup').sort((a, b) => b.moving_min - a.moving_min)[0];
  if (!act) return null;
  const L = fromLaps(session, act);
  let reps = L.reps, parts = L.parts, method = 'laps';
  if (!L.done) { reps = fromSeries(session, steps, act); parts = []; method = 'detected'; }
  const found = reps.filter(r => !r.missing).length;
  if (!found) return { method: 'none', planned: steps.length, found: 0, missing: steps.length, reps: [], parts: [] };
  const out = reps.map(r => {
    const t = steps[r.step]?.pace;
    if (r.missing) return { n: r.step + 1, target: t?.txt || null, missing: true };
    const p = Math.round(r.pace), delta = t ? (p < t.lo ? p - t.lo : p > t.hi ? p - t.hi : 0) : null;
    return { n: r.step + 1, target: t?.txt || null, pace: fmtSec(p), pace_s: p, delta_s: delta, dur_s: Math.round(r.dur), km: Math.round(r.km * 100) / 100,
      avg_hr: r.avg_hr ?? null, max_hr: r.max_hr ?? null, ...evenness(r, act) };
  });
  const did = out.filter(r => !r.missing), ps = did.map(r => r.pace_s), ds = did.filter(r => r.delta_s != null).map(r => r.delta_s);
  return { method, planned: steps.length, found, missing: steps.length - found, reps: out, parts,
    avg_pace: fmtSec(mean(ps)), avg_delta_s: ds.length ? Math.round(mean(ds)) : null,
    best: fmtSec(Math.min(...ps)), fade_s: did.length > 1 ? ps[ps.length - 1] - ps[0] : null };
}
const sgn = d => d == null ? '' : d === 0 ? ' ✓' : ` ${d > 0 ? '+' : '−'}${Math.abs(d)}`;
const PN = { warmup: 'warm-up', cooldown: 'cool-down', easy: 'easy', recovery: 'recovery', strides: 'strides' };
/** Warm-up / cool-down line from the lap alignment. */
export function partsLine(x) {
  return (x?.parts || []).map(p => `${PN[p.kind] || p.kind} ${p.missing ? 'not done' : `${fmtDur(p.dur_s)}${p.pace ? ` @${p.pace}` : ''}${p.avg_hr ? ` HR ${p.avg_hr}` : ''}`}`).join(' · ');
}
/** One-line Markdown summary for the report. */
export function repsLine(x) {
  if (!x) return '';
  if (!x.found) return `Reps: none recognised (${x.planned} planned) – no lap or run section matched the plan`;
  const r = x.reps.map(r => r.missing ? '– (not done)' : `${r.pace}${sgn(r.delta_s)}${r.uneven ? `⚠(${fmtSec(r.fast_pace_s)} for ${fmtDur(r.fast_s)}, then slowed)` : ''}`).join(', ');
  const hr = x.reps.filter(r => r.avg_hr).map(r => r.avg_hr), pl = partsLine(x);
  return `Reps (${x.method === 'laps' ? 'watch laps' : 'detected ±30 s'}, ${x.found}/${x.planned}${x.missing ? `, ${x.missing} not done` : ''}): ${r} · avg ${x.avg_pace}${x.avg_delta_s != null ? ` (${x.avg_delta_s === 0 ? 'on target' : `${x.avg_delta_s > 0 ? '+' : '−'}${Math.abs(x.avg_delta_s)} s/km vs target`})` : ''}`
    + `${x.fade_s != null ? ` · first→last ${x.fade_s >= 0 ? '+' : '−'}${Math.abs(x.fade_s)} s/km` : ''}${hr.length ? ` · rep HR ${Math.min(...hr) === Math.max(...hr) ? hr[0] : `${Math.min(...hr)}–${Math.max(...hr)}`}` : ''}${pl ? ` · ${pl}` : ''}`;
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
