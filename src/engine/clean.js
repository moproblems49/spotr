// Every row another person can write goes through here before any screen sees it. The app renders
// workout JSON directly, so one malformed post used to crash it for everybody who loaded that post,
// and a malformed imported program crashed it on every launch. Valid data comes back unchanged.
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v) => v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const num = (v) => (v == null || typeof v === "number" ? v : parseFloat(String(v).replace(/,/g, "")) || 0);

// A name that is also a built-in property ("constructor") breaks every map keyed by exercise name.
export function safeName(v) {
  const s = typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  return s in {} ? `${s}.` : s;
}
// Copies only the plain values; `keep` names nested keys the caller cleans itself.
function flat(o, keep = []) {
  const out = {};
  for (const k of Object.keys(o)) if (k !== "__proto__" && (scalar(o[k]) || keep.includes(k))) out[k] = o[k];
  return out;
}
export function cleanExercises(list, card = false) {
  if (!Array.isArray(list)) return [];
  return list.filter(isObj).map(ex => {
    const out = flat(ex, ["sets"]);
    out.name = safeName(ex.name);
    if (Array.isArray(ex.sets)) out.sets = ex.sets.filter(isObj).map(s => {
      const c = flat(s);
      if (card) { if ("w" in c) c.w = num(c.w); if ("r" in c) c.r = num(c.r); }
      return c;
    });
    else if (card || !scalar(ex.sets ?? null)) out.sets = [];
    return out;
  });
}
export function cleanHr(h) {
  if (!isObj(h)) return null;
  const out = {};
  for (const k of Object.keys(h)) if (k !== "__proto__" && scalar(h[k])) out[k] = h[k];
  for (const k of ["avg", "peak"]) if (k in out) out[k] = num(out[k]);
  return out;
}
export function cleanWorkout(w) {
  if (!isObj(w)) return null;
  const out = flat(w, ["exercises", "hrSummary"]);
  if ("name" in w) out.name = typeof w.name === "string" ? w.name : "";
  for (const k of ["volume", "duration"]) if (k in out) out[k] = num(out[k]);
  out.exercises = cleanExercises(w.exercises, true);
  if ("hrSummary" in w) { const h = cleanHr(w.hrSummary); if (h) out.hrSummary = h; else delete out.hrSummary; }
  return out;
}
export function cleanDays(days) {
  if (!Array.isArray(days)) return [];
  return days.filter(isObj).map(d => {
    const out = flat(d, ["exercises"]);
    if ("name" in d) out.name = typeof d.name === "string" ? d.name : "";
    out.exercises = cleanExercises(d.exercises);
    return out;
  });
}
function cleanFlatObj(o, nested) {
  if (!isObj(o)) return null;
  const out = flat(o);
  if (nested && isObj(o[nested])) out[nested] = flat(o[nested]);
  return out;
}
const text = (v) => (v == null || typeof v === "string" ? v : "");

// Cleans whichever of the known JSON columns a row carries, so a trimmed select still works.
export function cleanRow(r) {
  if (!isObj(r)) return r;
  const out = { ...r };
  if ("workout" in r) out.workout = cleanWorkout(r.workout);
  if ("exercises" in r) out.exercises = cleanExercises(r.exercises);
  if ("days" in r) out.days = cleanDays(r.days);
  if ("hr_summary" in r) out.hr_summary = cleanHr(r.hr_summary);
  if ("achievement" in r) out.achievement = cleanFlatObj(r.achievement, "muscles");
  for (const k of ["run", "yoga"]) if (k in r) out[k] = cleanFlatObj(r[k]);
  for (const k of ["caption", "day_name", "type"]) if (k in r) out[k] = text(r[k]);
  return out;
}
const TABLES = /^(posts|group_posts|workout_history|public_workouts|programs)(\?|$)/;
export function cleanRows(path, data) {
  if (!TABLES.test(String(path || ""))) return data;
  return Array.isArray(data) ? data.map(cleanRow) : cleanRow(data);
}
