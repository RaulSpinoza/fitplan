// Plan schema validation and merge logic (pure functions, testable in Node).
import { isISODate } from './util.js';
import { PACE_RE } from './reps.js';
export const SCHEMA = 'fitplan.plan/1.1';
export const SCHEMAS = ['fitplan.plan/1.0', 'fitplan.plan/1.1'];          // 1.1 = 1.0 + structured run blocks (validated)
export const KINDS = ['warmup', 'cooldown', 'easy', 'recovery', 'strides', 'interval', 'tempo', 'threshold', 'steady', 'race_pace'];
export const TYPES = ['run', 'bike', 'strength', 'ocr', 'mobility', 'rest', 'race', 'other'];

export function validatePlan(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['File is not a JSON object'];
  if (!SCHEMAS.includes(p.schema)) e.push(`schema must be "${SCHEMA}" (found "${p.schema}")`);
  const v11 = p.schema === 'fitplan.plan/1.1';
  if (!Number.isInteger(p.plan_version) || p.plan_version < 1) e.push('plan_version must be an integer ≥ 1');
  if (!isISODate(p.valid_from)) e.push('valid_from must be a date yyyy-mm-dd');
  if (!Array.isArray(p.sessions)) e.push('sessions must be an array');
  if (p.athlete?.zones && !(Array.isArray(p.athlete.zones) && p.athlete.zones.length === 4 && p.athlete.zones.every((z, i, a) => Number.isFinite(z) && (i === 0 || z > a[i - 1]))))
    e.push('athlete.zones must be 4 ascending upper limits, e.g. [117,130,142,154]');
  (p.races || []).forEach((r, i) => {
    if (!r.id) e.push(`races[${i}]: id missing`);
    if (!isISODate(r.date)) e.push(`races[${i}] ${r.id || ''}: date invalid`);
    if (!r.name) e.push(`races[${i}] ${r.id || ''}: name missing`);
  });
  const ids = new Set();
  (p.sessions || []).forEach((s, i) => {
    const tag = `sessions[${i}] ${s.id || ''}`;
    if (!s.id) e.push(`${tag}: id missing`);
    else if (ids.has(s.id)) e.push(`${tag}: duplicate id`); else ids.add(s.id);
    if (!isISODate(s.date)) e.push(`${tag}: date invalid`);
    else if (isISODate(p.valid_from) && s.date < p.valid_from) e.push(`${tag}: date before valid_from`);
    if (!TYPES.includes(s.type)) e.push(`${tag}: type must be one of ${TYPES.join('|')}`);
    if (!s.title) e.push(`${tag}: title missing`);
    if (s.blocks && !Array.isArray(s.blocks)) e.push(`${tag}: blocks must be an array`);
    else if (v11 && ['run', 'race'].includes(s.type)) (s.blocks || []).forEach((b, k) => {
      const bt = `${tag} blocks[${k}]`;
      if (b.kind != null && !KINDS.includes(b.kind)) e.push(`${bt}: kind must be one of ${KINDS.join('|')}`);
      if (b.pace != null && !(typeof b.pace === 'string' && PACE_RE.test(b.pace.trim()))) e.push(`${bt}: pace must be "m:ss" or "m:ss-m:ss" (found "${b.pace}")`);
      if (b.reps != null && !(Number.isInteger(b.reps) && b.reps >= 1)) e.push(`${bt}: reps must be an integer ≥ 1`);
      if (b.kind === 'interval' && !(b.duration_s > 0 || b.distance_m > 0)) e.push(`${bt}: interval needs duration_s or distance_m per rep`);
      if (['tempo', 'threshold', 'steady', 'race_pace'].includes(b.kind) && !(b.duration_s > 0 || b.duration_min > 0 || b.distance_m > 0 || b.distance_km > 0)) e.push(`${bt}: ${b.kind} needs duration_min/duration_s or distance_km/distance_m`);
    });
  });
  return e;
}

// Locked = user set a status manually (auto-proposed statuses from FIT import do not lock).
const locked = (logs, id) => { const l = logs[id]; return !!l && l.status && l.status !== 'pending' && !l.auto; };
const sig = s => JSON.stringify({ ...s, plan_version: undefined });

/** current: stored sessions; logs: {id: log}; plan: validated plan. Returns diff + resulting sessions. */
export function mergePlan(current, logs, plan) {
  const vf = plan.valid_from;
  const incoming = new Map(plan.sessions.map(s => [s.id, { ...s, slot: s.slot ?? 1, plan_version: plan.plan_version }]));
  const result = [], added = [], changed = [], removed = [], kept = [];
  const seen = new Set();
  for (const s of current) {
    if (s.date < vf || locked(logs, s.id)) {
      result.push(s); seen.add(s.id);
      if (incoming.has(s.id) && s.date >= vf) kept.push(s);
      continue;
    }
    if (incoming.has(s.id)) {
      const n = incoming.get(s.id); result.push(n); seen.add(s.id);
      if (sig(n) !== sig(s)) changed.push(n);
    } else removed.push(s);
  }
  for (const [id, n] of incoming) if (!seen.has(id)) { result.push(n); added.push(n); }
  result.sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
  return { added, changed, removed, kept, sessions: result };
}
