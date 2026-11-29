// Leaf primitives shared by every engine module and by App.jsx.
//
// This file exists so the engine modules never have to import from App.jsx — a circular import
// between a 20k-line module and its own helpers is exactly the kind of fragile wiring that breaks
// differently under Vite than it does under esbuild. Nothing in here imports anything: keep it
// that way, and this stays the safe bottom of the dependency graph.
//
// dateKeyOf/dateFromKey are a matched pair and must stay together — a bare "YYYY-MM-DD" parses as
// midnight UTC, which reads as the PREVIOUS EVENING everywhere west of Greenwich, so dateFromKey
// anchors at local noon. Four call sites once used the bare parse and reported every session a day
// early. workingDone is the one definition of "a set that counts" (done, and not a warmup; a set
// with no type is legacy and still counts).

const IS_DEV = !!(import.meta.env && import.meta.env.DEV); // true in `vite dev`, false in production builds

const devWarn = (...args) => { if (IS_DEV) console.warn(...args); };

const devError = (...args) => { if (IS_DEV) console.error(...args); };


// Get the most recent COMPLETED session for an exercise (across all sets)
// Working sets only: marked done, and not a warmup. Volume and set counts have to agree
// everywhere, and they didn't — the finish summary excluded warmups while History, the feed,
// Profile and the weekly stats all counted them, so the SAME workout read a few thousand pounds
// heavier depending on which screen you were looking at. One definition, used by all of them.
function workingDone(sets) { return (sets || []).filter(s => s.done && s.type !== "warmup"); }

// ONE local-date key. This exact template literal was written out THIRTEEN times across App.jsx
// — Body Battery, the activity reads, the RHR trend, the body-weight log, the streak, the
// strength-score snapshots. All thirteen were byte-identical, so nothing had drifted yet, but the
// volume maths had eight copies and two of those HAD diverged. Accepts a Date or an epoch ms.
function dateKeyOf(t) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }

// THE INVERSE, AND IT IS NOT `new Date(key)`. A bare "2026-08-10" is parsed by the spec as midnight
// UTC, and every getter that reads it back — getDate(), toLocaleDateString() — is LOCAL. West of
// Greenwich that lands on the previous EVENING, so the whole day reads one earlier: a Monday
// session displayed as "Aug 9" in the exercise's Recent list and "8/9" on the chart axis, while
// the chart's own hold-to-read tooltip (which already parsed at local noon) correctly said
// "Mon, Aug 10". Noon is the safe anchor — no timezone on Earth is 12 hours from UTC in a way that
// moves the date, and it survives DST. Accepts a full timestamp too, since some rows carry
// `created_at` rather than a date key.
function dateFromKey(v) {
  const str = String(v ?? "");
  return new Date(str.length <= 10 ? str + "T12:00:00" : str);
}


// Local-date key YYYY-MM-DD. MUST use local components, not toISOString() (which is
// UTC and shifts the day for users in positive-UTC timezones, misaligning the
// heatmap/calendar and day-grouping of workouts).
const dKey = (d = new Date()) => {
  const dt = (d instanceof Date) ? d : new Date(d);
  return dateKeyOf(dt);
};


const LBS_TO_KG = 0.453592;

const LBS_PER_KG = 1 / LBS_TO_KG; // 2.2046 — single source of truth for kg→lbs (replaces scattered 2.205 literals)


function cvt(w, from, to) {
  if (!w || from === to) return w;
  const n = parseFloat(w);
  if (isNaN(n)) return w;
  if (from === "lbs" && to === "kg") return Math.round(n * LBS_TO_KG * 10) / 10;
  if (from === "kg" && to === "lbs") return Math.round(n / LBS_TO_KG * 10) / 10;
  return n;
}



// ═════════════════════════════════════════════════════════════════════════════
// UTILITIES
// ═════════════════════════════════════════════════════════════════════════════
// ★ THE STORED RECOVERY SNAPSHOT NEVER EXPIRED, AND `capturedAt` — WRITTEN FOR EXACTLY THIS —
// HAD ZERO READERS. `store.recovery` is only ever overwritten by a SUCCESSFUL HealthKit read
// (`recovery: rec || p.recovery`), so a watch that dies, is left on the charger, or loses its
// permission leaves last week's HRV, resting pulse and sleep sitting there being presented as
// today's readiness — driving charge0, the muscle map's colour and the Body Battery headline,
// with nothing on screen saying the data is old. The engine already has an honest answer for
// "no signal at all" (charge0 estimated from training recency), and it could never be reached.
// 36h, matching readRecoveryFrom's own read window: a snapshot older than the window it was
// drawn from cannot correspond to any night a fresh read would find.
// A snapshot with NO `capturedAt` is treated as fresh, deliberately — that is exactly today's
// behaviour, so this cannot blank the number for anyone holding a pre-`capturedAt` snapshot, and
// every snapshot written since carries the field. The guard tightens over time rather than
// changing what anyone sees the moment it ships.
const RECOVERY_MAX_AGE_MS = 36 * 36e5;
function freshRecovery(store, now) {
  const rec = store?.recovery;
  if (!rec) return null;
  const t = rec.capturedAt ? Date.parse(rec.capturedAt) : NaN;
  if (Number.isFinite(t) && (now.getTime() - t) > RECOVERY_MAX_AGE_MS) return null;
  return rec;
}

const uid = () => Math.random().toString(36).slice(2,10);

// A workout's elapsed time as a card shows it. Over 5 hours is a timer left running, not a
// session (one real card read "25h 39m"), so it is unknown and the caller shows nothing. Same
// 5-hour ceiling the importer applies. Under a minute is "<1m", never "0m".
const MAX_SESSION_SECS = 5 * 3600;
function fmtWorkoutDuration(secs, { hours = true } = {}) {
  const n = Number(secs) || 0;
  if (n <= 0 || n > MAX_SESSION_SECS) return null;
  if (n < 60) return "<1m";
  const m = Math.floor(n / 60);
  if (!hours || m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
}

export { fmtWorkoutDuration, MAX_SESSION_SECS, IS_DEV, devWarn, devError, dateKeyOf, dateFromKey, workingDone, dKey, LBS_TO_KG, LBS_PER_KG, cvt, uid, RECOVERY_MAX_AGE_MS, freshRecovery };
