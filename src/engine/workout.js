// WORKOUT MATHS — volume, set counting, 1RM, PR detection, progression and training load.
//
// Extracted from App.jsx verbatim; nothing here changed. This is the layer CLAUDE.md keeps calling
// "ONE definition": sessionVolume/workingDone for what counts as a working set, progSetCount for a
// program day's set count, epley1RM for an estimated max, sessionPRNames for a PR badge,
// postWorkoutPayload for a shared card, detectDeloadNeeded for a plateau verdict. Every one of
// those replaced a fistful of inline copies that had drifted apart and started contradicting each
// other on screen — so if you need one of these numbers, IMPORT IT, never re-derive it locally.
//
// Pure and UI-free: no React, no theme, no DOM. Takes sessions/sets/stores in, returns numbers.
import { workingDone, dKey, LBS_PER_KG, cvt } from "./core.js";
import { isLiftExercise, setKindOf } from "./exercises.js";

// Detect exercises where weight is loaded on ONE end of the bar only (T-bar row, landmine
// variants). For these, the "bar" doesn't add resistance — the user enters total plate
// weight directly, and we show plates as a single stack, not "per side."
function isOneSidedBarbell(name) {
  if (!name) return false;
  return /\bt-?bar\b|\blandmine\b/i.test(name);
}


// ONE definition of an estimated 1RM. Epley is `w × (1 + reps/30)`, which ESTIMATES a max from a
// multi-rep set — but at ONE rep there is nothing to estimate: the weight you just lifted IS your
// one-rep max. The raw formula still multiplies by 31/30 and adds 3.3%, so entering 225×1 reported
// a max of 233. The formula was inlined in seven places and every one of them had this bug, so the
// calculator and the Est-1RM PR badge could disagree about the same set. They all come here now.
//
// `cap` clamps the rep count first: Epley overstates badly past ~12 reps (a 20-rep burnout set
// would mint a fake PR), so the PR/trend callers pass a cap while the user-facing calculator
// doesn't — there the user chose the number and we shouldn't silently substitute another.
// Returns an unrounded number, or 0 for junk input; callers round if they display it.
function epley1RM(weight, reps, cap = 0) {
  const w = parseFloat(weight), rRaw = parseInt(reps);
  if (!isFinite(w) || !isFinite(rRaw) || w <= 0 || rRaw < 1) return 0;
  const r = cap ? Math.min(rRaw, cap) : rRaw;
  return r === 1 ? w : w * (1 + r / 30);
}

function calc1RM(weight, reps) {
  if (!weight || !reps) return null;
  const v = epley1RM(weight, reps);
  return v ? Math.round(v) : null;
}

// Strong/Hevy-style PR check: a single set can set a PR in raw weight, estimated 1RM
// (weight scaled for reps via Epley, capped at 12 reps so high-rep sets can't inflate it),
// and/or single-set volume (weight × reps) — independently, and more than one can fire at once.
// store.prs holds weight bests (synced); prsE1rm/prsVolume are additive, local-only extensions.
function getSetPRTypes(store, exName, weight, reps, unit) {
  const w = parseFloat(weight), r = parseInt(reps);
  if (!exName || !w || !r || w <= 0 || r < 1 || !isLiftExercise(exName)) return { types: [], wLbs: 0, e1rmLbs: 0, volLbs: 0 };
  const wLbs = unit === "lbs" ? w : cvt(w, "kg", "lbs");
  const e1rmLbs = Math.round(epley1RM(wLbs, r, 12));
  const volLbs = wLbs * r;
  const types = [];
  // First-log rule (Nov 26): no record of this lift at all means this set is the baseline, not a
  // PR — so the live badge/confetti stays quiet, matching finish-time and reconstructPrEvents.
  const known = (store.prs?.[exName] || 0) > 0 || (store.prsE1rm?.[exName] || 0) > 0 || (store.prsVolume?.[exName] || 0) > 0;
  if (!known) return { types, wLbs, e1rmLbs, volLbs };
  if (wLbs > (store.prs?.[exName] || 0)) types.push("weight");
  if (e1rmLbs > (store.prsE1rm?.[exName] || 0)) types.push("e1rm");
  if (volLbs > (store.prsVolume?.[exName] || 0)) types.push("volume");
  return { types, wLbs, e1rmLbs, volLbs };
}


// Volume in the session's OWN unit (callers convert if they need to) — matches what every one of
// these call sites was already doing with raw weights.
function sessionVolume(sess) {
  // Lifts only: a cardio row's minutes × distance and a plank's seconds are not pounds moved.
  return (sess?.exercises || []).filter(ex => isLiftExercise(ex.name)).reduce((a, ex) => a + workingDone(ex.sets)
    .reduce((b, s) => b + (parseFloat(s.weight) || 0) * (parseFloat(s.reps) || 0), 0), 0);
}


// The workout payload a feed / group post carries. ONE definition.
//
// This gets rebuilt in three places when a workout is edited (the local post, the server feed post,
// the server group posts) as three identical copy-pasted blocks — and all three had drifted from
// the ORIGINAL write at finish: they counted WARMUPS into `volume` and listed warmup sets on the
// card. So sharing a workout showed working-set volume, then editing it silently inflated the same
// card (up to 17.5% on real data — a leg day History reports as 8,440 read 9,920), and the feed
// disagreed with History about a session neither had meaningfully changed. Warmups also can't set
// a PR, so `isPR` reads the working sets too.
// `prNames` is the set of exercises that ACTUALLY hit a PR this session — the finish path knows
// this and it's the truthful answer. A rebuild long after the fact doesn't, so it falls back to
// comparing the top working set against the stored max. `store.prs` is held in LBS, so that
// comparison must convert first (`unit` = the SESSION's unit): comparing a raw 100kg top set
// against a 220lb stored max meant a kg user's card never showed a PR flag.
function postWorkoutPayload(exercises, prs, prNames, unit = "lbs") {
  const out = (exercises || []).filter(e => e.name).map(ex => {
    const done = workingDone(ex.sets);
    const maxLbs = cvt(Math.max(0, ...done.map(s => parseFloat(s.weight) || 0)), unit, "lbs");
    return {
      name: ex.name,
      isPR: !isLiftExercise(ex.name) ? false : prNames ? prNames.has(ex.name) : (maxLbs > 0 && maxLbs >= ((prs || {})[ex.name] || 0) * 0.99),
      sets: done.map(s => ({ w: parseFloat(s.weight) || 0, r: parseFloat(s.reps) || 0 })),
    };
  }).filter(ex => ex.sets.length > 0);   // an exercise with nothing logged isn't part of the card
  // The card still LISTS cardio and holds; it just doesn't add them to pounds moved.
  return { exercises: out, volume: Math.round(out.filter(ex => isLiftExercise(ex.name)).reduce((a, ex) => a + ex.sets.reduce((b, s) => b + s.w * s.r, 0), 0)) };
}


// How one set reads on a shared card (the feed post and the group chat bubble). Cardio is minutes +
// distance and a hold is seconds; printing those as weight × reps read "15×1.2".
// A null postUnit (an old group card) names no distance unit.
function cardSetParts(exName, s, postUnit, displayUnit = postUnit) {
  const kind = setKindOf(exName);
  const dist = !postUnit ? "" : postUnit === "kg" ? "km" : "mi";
  const wt = (w) => (postUnit ? cvt(w, postUnit, displayUnit) : w);
  if (kind === "cardio") return s.w > 0
    ? { kind, big: `${s.w}`, unit: "min", tail: s.r > 0 ? ` · ${s.r}${dist ? ` ${dist}` : ""}` : "" }
    : { kind, big: `${s.r}`, unit: dist, tail: "" };
  if (kind === "timed") return { kind, big: `${s.r}`, unit: "s", tail: s.w > 0 ? ` · +${wt(s.w)}` : "" };
  return s.w > 0
    ? { kind, big: `${wt(s.w)}`, unit: "", tail: `×${s.r}` }
    : { kind, big: `${s.r}`, unit: " reps", tail: "" };
}

// Which exercises in a SAVED session stand at (or within 1% of) their stored PR. One rule, shared
// with the cards via postWorkoutPayload. History had two separate copies of this and both were
// wrong: they used a 0.98 threshold where the cards used 0.99, and one of them "converted" by
// scaling the stored LBS pr UP by LBS_PER_KG for a kg session — the wrong direction, so a kg
// lifter's top set had to beat ~2.2× its real PR and the badge could never appear.
// The TRUE best working set (in LBS) for each named exercise, recomputed from a history object.
// Pass the history you want it measured against — after an edit or a delete that means the
// post-change history, which the closure's `store` does not yet hold.
//
// This exists because nothing in the app could ever LOWER a PR. The edit path only raised
// store.prs, personal_records kept the old row, and loadUserData merges server ∪ history ∪
// in-memory taking the MAX of all three — so correcting a mistyped 315 down to 225, or deleting
// the session that held it, left 315 standing as a PR for a set that exists nowhere in the data,
// with no way to remove it. A returned 0 means the exercise has no working sets left at all.
function historyMaxPRs(history, names) {
  const want = new Set((names || []).filter(Boolean));
  const out = {};
  want.forEach(n => { out[n] = 0; });
  Object.values(history || {}).forEach(day => {
    Object.values(day || {}).forEach(w => {
      const wu = w?.unit || "lbs";
      (w?.exercises || []).forEach(ex => {
        if (!ex?.name || !want.has(ex.name) || !isLiftExercise(ex.name)) return;
        (ex.sets || []).forEach(s => {
          const done = s?.done === true || (s?.done === undefined && parseFloat(s?.reps) > 0);
          if (!done || s?.type === "warmup") return;
          const wt = parseFloat(s.weight), r = parseInt(s.reps);
          if (!wt || wt <= 0 || !r || r < 1) return;
          const lbs = wu === "lbs" ? wt : cvt(wt, "kg", "lbs");
          if (lbs > out[ex.name]) out[ex.name] = lbs;
        });
      });
    });
  });
  return out;
}


function sessionPRNames(sess, prs) {
  const payload = postWorkoutPayload(sess?.exercises, prs, null, sess?.unit || "lbs");
  return new Set(payload.exercises.filter(e => e.isPR).map(e => e.name));
}


// Does this post's card come from this session? BY ID ONLY.
//
// This used to fall back to "same day name, within 24h" when a post had no client_id, and that
// guess cost us twice: editing the morning "Push Day A" PATCHED THE EVENING session's card with
// the morning's numbers (server-side, permanent), and wiring the delete through it could remove a
// different workout's card from the feed forever. Both were verified end to end.
//
// A card written before client_id existed therefore stops auto-syncing on edit and stops being
// deleted alongside its workout. That is the deliberate trade: a stale card the user can fix or
// delete by hand beats silently corrupting a DIFFERENT workout's card. Everything written since
// the duplicate-post fix carries the id, and every share path stamps it now.
//
// `sess` and `dateKey` are kept in the signature: callers read better passing what they mean, and
// they document what identifies a session if this ever needs a smarter rule.
function matchesSession(post, sid, sess, dateKey) {
  if (!post || post.type !== "workout" || !post.workout) return false;
  const pcid = post.clientId ?? post.client_id ?? null;
  return pcid != null && sid != null && String(pcid) === String(sid);
}


// How many sets an exercise represents. ONE definition — the program editor, the reorder list and
// startWorkout must all agree, and they didn't: the built-in templates and the day-preview "+ add"
// path write only `reps:"3×12-15"` and no `sets` field, so the editor's stepper showed the default
// 3 while the reorder list showed "0 sets" for the same exercise. Handles both shapes:
//   - a LIVE session exercise, where `sets` is the array of actual sets (0 is a real answer)
//   - a PROGRAM day exercise, where `sets` is a count, possibly absent — then fall back to the
//     leading "N×" in the reps string ("4×8-12" → 4), else 3, exactly as startWorkout does.
function progSetCount(ex) {
  if (Array.isArray(ex?.sets)) return ex.sets.length;
  const n = parseInt(ex?.sets);
  if (n > 0) return n;
  const lead = String(ex?.reps || "").match(/^\s*(\d+)\s*[×x*]/i);
  return lead ? parseInt(lead[1]) : 3;
}


// "4×8–12" for a PROGRAM exercise, whatever shape it stored its sets in.
// The set count comes from progSetCount, so a chip built with this and the day preview's
// "total sets" tile can never disagree — they are the same function. The rep half is `ex.reps`
// with any leading "N×" stripped, because that N IS the set count and would otherwise print
// twice ("4×4×8–12"). A day whose reps are a bare range ("8–12") stores no set count anywhere,
// so it reads progSetCount's default of 3 — the same number the tile totals.
function progSetsReps(ex) {
  const reps = String(ex?.reps || "").replace(/^\s*\d+\s*[×x*]\s*/i, "").trim() || "8–12";
  return `${progSetCount(ex)}×${reps}`;
}


// What you actually BEAT this session, lift by lift.
//
// The summary already showed total volume vs last time, but session tonnage is an abstract number
// an experienced lifter doesn't train for — they train the LIFT. This compares each exercise's top
// working set against the last time that exercise was trained and reports the concrete win:
// heavier, or the same weight for more reps. That's the sentence people screenshot.
//
// `topSet` ranks by weight first, then reps, so "225x3" beats "205x8" — matching how a lifter
// reads their own log. First-time exercises are reported separately rather than as a "win": there
// was nothing to beat.
// Two set shapes exist and they are NOT interchangeable: a LIVE session set is
// {weight,reps,done,type} (strings, needs the warmup/done filter), while getLastExerciseSession
// hands back already-filtered {w,r} number pairs. Mixing them up silently yields "no previous
// data" for every lift, which reads as "first time" on a lift you've done for years.
function bestPair(pairs) {
  return (pairs || []).reduce((best, p) => {
    if (!best) return p;
    if (p.w > best.w || (p.w === best.w && p.r > best.r)) return p;
    return best;
  }, null);
}

function topSet(sets) {
  return bestPair(workingDone(sets).map(sx => ({ w: parseFloat(sx.weight) || 0, r: parseFloat(sx.reps) || 0 })));
}

function sessionWins(session, store, sid, unit = "lbs") {
  const out = [];
  for (const ex of (session?.exercises || [])) {
    if (!ex.name) continue;
    // A run's two numbers are MINUTES and DISTANCE, a plank's are load and SECONDS — neither is a
    // weight x reps, so "heavier / more reps than last time" means nothing for them, and the line
    // printed "Treadmill Run 20lbs x 1.5, +5lbs" (Muse). Lifts only, like every other PR path.
    // ...but they CAN beat last time, on their own terms (Muse, Dec 12: the finish screen dropped
    // Treadmill/Rowing and Plank entirely). Cardio: further, else longer. A timed hold: longer.
    // Compared with this lift's own previous session, in the same done-set shape.
    const kind = setKindOf(ex.name);
    if (kind === "cardio" || kind === "timed") {
      const done = (ex.sets || []).filter(st => st.done && st.type !== "warmup")
        .map(st => ({ w: parseFloat(st.weight) || 0, r: parseFloat(st.reps) || 0 }));
      if (!done.length) continue;
      const prev = getLastExerciseSession(store, ex.name, sid);
      if (!prev) continue;   // a first time is not a win to report (the list drops "first" anyway)
      // Sums ROUNDED before comparing (1.1 + 2.2 mi is 3.3000000000000003 in floats, which read
      // "+0 mi" against a 3.3 mi run), and a gain that rounds to nothing is not a win.
      const r2 = x => Math.round(x * 100) / 100;
      const sum = (arr, k) => r2(arr.reduce((t, x) => t + (x[k] || 0), 0));
      if (kind === "cardio") {
        // Distance is km in a kg session and mi in a lbs session, so last time's distance is
        // converted into today's before comparing (3 mi vs 4 km read "+1 km" — audit, Dec 13).
        const toMi = u => (u === "kg" ? 1 / 1.609344 : 1);
        const conv = toMi(prev.unit || "lbs") / toMi(unit);
        const dist = sum(done, "r"), mins = sum(done, "w");
        const pDist = r2(sum(prev.sets, "r") * conv), pMins = sum(prev.sets, "w");
        if (dist > 0 && pDist > 0) {
          // Further wins; at the SAME distance, FASTER wins — more minutes for the same distance is
          // a slower run, which the first cut reported as "+5 min" (audit, Dec 13).
          if (r2(dist - pDist) >= 0.01) out.push({ name: ex.name, kind: "distance", d: dist, m: mins, by: r2(dist - pDist) });
          else if (Math.abs(dist - pDist) < 0.01 && mins > 0 && pMins > 0 && r2(pMins - mins) >= 0.1)
            out.push({ name: ex.name, kind: "faster", d: dist, m: mins, by: Math.round((pMins - mins) * 10) / 10 });
        } else if (dist === 0 && pDist === 0 && mins > 0 && r2(mins - pMins) >= 0.1) {
          // Time only on both sides (a bike or elliptical with no distance): longer is the win.
          out.push({ name: ex.name, kind: "duration", d: 0, m: mins, by: Math.round((mins - pMins) * 10) / 10 });
        }
        // Distance today but none last time (or the reverse): nothing comparable, so no claim.
      } else {
        const best = Math.max(...done.map(x => x.r)), pBest = Math.max(0, ...prev.sets.map(x => x.r));
        if (best > pBest) out.push({ name: ex.name, kind: "hold", s: best, by: best - pBest });
      }
      continue;
    }
    if (!isLiftExercise(ex.name)) continue;
    const now = topSet(ex.sets);
    if (!now || (!now.w && !now.r)) continue;
    // getLastExerciseSession walks history newest-first; this session may already be saved into
    // history by the time the summary renders, so skip the row this finish just wrote.
    const prev = getLastExerciseSession(store, ex.name, sid);
    // CONVERT. getLastExerciseSession returns raw numbers in the PREVIOUS session's own unit and
    // hands back `.unit` precisely so the caller converts — suggestNextSet does. Comparing raw
    // across a unit switch invents wins and hides real ones: 100kg last time vs 225lbs today
    // reads as "+125", and 225lbs vs 102.5kg today reads as no win at all.
    const prevTop = prev                                 // already {w,r} pairs — see bestPair
      ? (p => p && { w: cvt(p.w, prev.unit || "lbs", unit), r: p.r })(bestPair(prev.sets))
      : null;
    if (!prevTop || (!prevTop.w && !prevTop.r)) { out.push({ name: ex.name, kind: "first", w: now.w, r: now.r }); continue; }
    if (now.w > prevTop.w) out.push({ name: ex.name, kind: "weight", w: now.w, r: now.r, by: Math.round((now.w - prevTop.w) * 10) / 10 });
    else if (now.w === prevTop.w && now.r > prevTop.r) out.push({ name: ex.name, kind: "reps", w: now.w, r: now.r, by: now.r - prevTop.r });
  }
  // Heavier beats more reps beats first-time; biggest jump first within a kind.
  const rank = { weight: 0, reps: 1, distance: 2, faster: 2, duration: 2, hold: 2, first: 3 };
  return out.sort((a, b) => (rank[a.kind] - rank[b.kind]) || ((b.by || 0) - (a.by || 0)));
}


// `skipSid` lets a caller ignore one session — the finish summary needs the PREVIOUS time an
// exercise was trained, and by the time it renders, this workout is already in history.
function getLastExerciseSession(store, exName, skipSid) {
  const dates = Object.keys(store.history||{}).sort().reverse();
  for (const d of dates) {
    const entries = Object.entries(store.history[d]||{});
    for (const [sessId, sess] of entries) {
      if (skipSid && sessId === skipSid) continue;
      const ex = sess.exercises?.find(e => e.name === exName);
      if (!ex) continue;
      // Filter to WORKING sets only — exclude warmups (their light weight + low reps would
      // otherwise mask real progression and make the engine recommend "same weight, push reps"
      // even when the user actually hit the top of their range on their working sets).
      const doneSets = (ex.sets||[]).filter(s =>
        s.type !== "warmup" &&
        (s.done === true || (s.done === undefined && parseFloat(s.reps) > 0))
      );
      if (doneSets.length > 0) {
        // Days-since needs LOCAL date math (the key is YYYY-MM-DD; constructing a Date
        // from that string parses as UTC midnight, which shifts the day in non-zero
        // timezones and can yield off-by-one daysSince).
        const todayKey = dKey();
        const todayMs = new Date(todayKey + "T12:00:00").getTime();
        const dMs = new Date(d + "T12:00:00").getTime();
        return {
          date: d,
          unit: sess.unit || "lbs",
          sets: doneSets.map(s => ({ w: parseFloat(s.weight)||0, r: parseFloat(s.reps)||0 })),
          daysSince: Math.max(0, Math.floor((todayMs - dMs) / 86400000)),
        };
      }
    }
  }
  return null;
}


// Parse rep range like "8-12" or "8–12" or "5,3,1" or "8" → { low, high }
function parseRepRange(reps) {
  if (!reps) return null;
  let s = String(reps).replace(/\s/g,"");
  // Program days store reps as "4×8-12" / "3x5" — a SET COUNT then the rep target. This used to
  // fall through to `null`, so double progression never ran for anything started from a program:
  // suggestNextSet silently dropped to its no-range path and could only ever offer "+1 rep" or a
  // bump at 10+ reps. Strip the leading count (only when a × / x separator makes it unambiguous,
  // so a genuine "3-5" range is never mistaken for a set count).
  s = s.replace(/^\d+[×x*]/i, "");
  // Trailing words like "8-12 reps" or "5 each side".
  s = s.replace(/[a-z].*$/i, "");
  // Range with dash or en-dash
  const m = s.match(/^(\d+)[–-](\d+)$/);
  if (m) {
    const low = parseInt(m[1]), high = parseInt(m[2]);
    // A reversed range ("12-8") would make every comparison against `high` nonsense.
    return { low: Math.min(low, high), high: Math.max(low, high) };
  }
  // Single number
  const n = parseInt(s);
  if (!isNaN(n) && /^\d+$/.test(s)) return { low: n, high: n };
  return null;
}


// Returns the last `limit` working-set sessions for an exercise, newest first.
// Each entry: { date, unit, sets:[{w,r}], daysSince, topWeight, topReps, volume }.
function getExerciseSessions(store, exName, limit = 5) {
  const dates = Object.keys(store.history || {}).sort().reverse();
  const out = [];
  const todayMs = new Date(dKey() + "T12:00:00").getTime();
  for (const d of dates) {
    const sessions = Object.values(store.history[d] || {});
    for (const sess of sessions) {
      const ex = sess.exercises?.find(e => e.name === exName);
      if (!ex) continue;
      const doneSets = (ex.sets || []).filter(s =>
        s.type !== "warmup" &&
        (s.done === true || (s.done === undefined && parseFloat(s.reps) > 0))
      );
      if (!doneSets.length) continue;
      const sets = doneSets.map(s => ({ w: parseFloat(s.weight) || 0, r: parseFloat(s.reps) || 0 }));
      const topWeight = Math.max(...sets.map(s => s.w));
      const topReps = Math.max(...sets.filter(s => s.w === topWeight).map(s => s.r), 0);
      const volume = sets.reduce((a, s) => a + s.w * s.r, 0);
      const dMs = new Date(d + "T12:00:00").getTime();
      out.push({
        date: d, unit: sess.unit || "lbs", sets,
        daysSince: Math.max(0, Math.floor((todayMs - dMs) / 86400000)),
        topWeight, topReps, volume,
      });
      if (out.length >= limit) return out;
    }
  }
  return out;
}


// HAS THIS EXERCISE MOVED FORWARD AT ALL? — the one question every stall test has to answer, and
// the one the old ones kept getting wrong because they only ever looked at the TOP set.
//
// `topReps` is the reps of the heaviest set, so a lifter who opens 40x12 every time and adds his
// progress further down the run — 40x12, 40x12, 40x10, 40x9 becoming 40x12, 40x12, 40x10, 40x10 —
// has a topReps series that is dead flat while every other set climbs. Measured on Mo's real
// Lateral Raises history (Jul 20 / Jul 30 / Aug 3): top set 12/12/12, total volume 1640/1720/1760.
// The banner called that a plateau and told him to drop 5 lbs on a session that was his best yet.
//
// So ask four questions, not one, and count ANY of them as progress: more weight, more reps on the
// top set, more total reps, more volume. Volume and total reps are what see the back half of a run.
//
// COMPARE THE BEST OF THE LAST TWO AGAINST THE BEST OF THE REST, not the newest against everything.
// One short session — three sets instead of four because the gym was closing — drops volume through
// the floor without meaning anything about strength, and a newest-vs-best test reads that as a
// stall on its own. Using the better of the two most recent absorbs a single off day. It also means
// a lifter who peaked one session ago and is now sliding gets a pass for one more session; that is
// the deliberate direction to err, because the cost of a missed stall is silence and the cost of a
// false one is being told to take weight off a bar you just set a record on.
function exerciseProgressed(sessions, unit) {
  if (sessions.length < 2) return true;   // not enough to call anything a plateau
  const series = sessions.map(s => ({
    // Volume and reps are compared across sessions, so both sides must be in ONE unit — a history
    // logged in kg read by an lbs user would otherwise invent progress out of the conversion.
    w: cvt(s.topWeight, s.unit, unit),
    topReps: s.topReps || 0,
    totalReps: (s.sets || []).reduce((a, x) => a + (x.r || 0), 0),
    vol: cvt(s.volume, s.unit, unit),
  }));
  const recent = series.slice(0, 2), older = series.slice(2);
  if (!older.length) return true;
  const best = (arr, k) => Math.max(...arr.map(x => x[k]));
  return ["w", "topReps", "totalReps", "vol"].some(k => best(recent, k) > best(older, k) + 1e-6);
}


// Deload / stall detection — THE one verdict for an exercise. The plateau banner and every set's
// progression chip both read it, so they cannot contradict each other.
//
// They used to be two separate tests and they disagreed constantly. The banner asked whether the
// top set was flat; each chip asked whether ITS OWN set index had gained reps since three sessions
// ago. On the same screen that produced this note, set 1 (12/12/12) said "deload to 35" while set 2
// (12/12/11) said "40x13" directly beneath it — opposite advice about the same exercise, one row
// apart, because the two sets had different rep histories. A stall is a property of the LIFT, not
// of a row in a table.
//
// `repsTarget` is optional. Pass it wherever the verdict sits next to per-set advice: without a
// target "stuck" has no meaning (holding 100x12 on an accessory for a month is a deliberate steady
// load, not a failure), and if the lifter is already at or past the top of the range then the
// honest advice is to ADD weight — which is exactly what the chips say, and the banner used to
// contradict. The AI coach passes nothing, deliberately: it writes prose about the big compounds
// with no chip beside it to disagree with, and a flat bench for four sessions is a stall whatever
// a program has written in its reps column.
// THE RULE IS TIME, NOT A SESSION COUNT (Mo, Nov 12): "deload after 3 weeks of no workout or no
// increase in weight or reps." It used to be "4 flat sessions", which is a month for someone who
// trains a lift weekly and ten days for someone who trains it twice a week — the same words, a
// threefold difference in what they meant. Two triggers now, both measured in days:
//   * LAYOFF — the lift was last done STALL_WINDOW_DAYS or more ago. Coming back at the old weight
//     is how people get hurt, so the advice is to start lighter, by more the longer the break.
//   * STALL — no gain in weight or reps across a span of at least STALL_WINDOW_DAYS. The window runs
//     from the newest session back to the first one that is that far behind it, so the verdict is
//     about three weeks of training whatever the frequency, and it still needs three sessions in
//     it: two points are a coincidence, not a plateau.
const STALL_WINDOW_DAYS = 21;

function detectDeloadNeeded(store, exName, unit, repsTarget = null) {
  if (!isLiftExercise(exName)) return { stalled: false };   // no plateau verdict on a run or a plank
  const sessions = getExerciseSessions(store, exName, 24);
  if (!sessions.length) return { stalled: false };
  const step = unit === "lbs" ? 5 : 2.5;
  const snap = w => Math.max(step, Math.round(w / step) * step);

  // LAYOFF. Measured from TODAY: the live session being logged is not in history yet, and once it
  // is finished its daysSince is 0, so the banner cannot fire about a gap the lifter just closed.
  const gap = sessions[0].daysSince;
  if (gap >= STALL_WINDOW_DAYS) {
    const last = cvt(sessions[0].topWeight, sessions[0].unit, unit);
    const weeks = Math.floor(gap / 7);
    // 10% back for three to five weeks off, 20% from six — a month's detraining is mostly
    // neuromuscular and comes back fast; two months is real lost strength.
    const dl = snap(last * (weeks >= 6 ? 0.8 : 0.9));
    if (dl >= last) return { stalled: false };   // nothing lighter to suggest (a bodyweight lift)
    return {
      stalled: true, kind: "layoff",
      sessions: 1, topWeight: last, deloadWeight: dl, daysOff: gap,
      title: "Welcome back",
      reason: `Last done ${weeks} weeks ago`,
      suggestion: `${weeks} weeks off this lift — start around ${dl} ${unit} and build back up`,
    };
  }

  const k = sessions.findIndex(s => s.daysSince - sessions[0].daysSince >= STALL_WINDOW_DAYS);
  if (k < 0) return { stalled: false };            // less than three weeks of history to judge
  const win = sessions.slice(0, k + 1);
  if (win.length < 3) return { stalled: false };
  const spanDays = win[win.length - 1].daysSince - sessions[0].daysSince;
  const norm = win.map(s => ({
    wU: cvt(s.topWeight, s.unit, unit),
    // `Math.max(1, …)`: a set marked done with a blank reps field gives topReps 0, and epley1RM
    // rightly refuses to estimate from that — but a 0 dropped into this series reads as a
    // catastrophic strength LOSS and can fire a false "deload" banner telling the lifter to drop
    // weight they haven't actually lost. Treat it as the single it effectively is (the weight
    // itself), which is what this line computed before the estimator was consolidated.
    e1rm: epley1RM(cvt(s.topWeight, s.unit, unit), Math.max(1, s.topReps || 0), 12),
  }));
  const recentRaw = win;
  const recent = norm;
  const topWeights = recent.map(s => s.wU);
  const maxTop = Math.max(...topWeights);
  const minTop = Math.min(...topWeights);
  const weightFlat = (maxTop - minTop) < (unit === "lbs" ? 5 : 2.5);
  const e1rms = recent.map(s => s.e1rm);
  const e1rmNotProgressing = e1rms[0] <= Math.max(...e1rms.slice(1)) + 0.01;
  // Progress anywhere in the exercise — not just on the top set — means this is not a plateau.
  const progressed = exerciseProgressed(recentRaw, unit);
  // At or past the top of the target range at a flat weight is the textbook cue to ADD load. That
  // is what the chips advise, so the banner must not be telling him to take load off.
  const range = repsTarget ? parseRepRange(repsTarget) : null;
  // "AT the top of the range" is a question about the LAST session, not about the window. The
  // first cut took `Math.max` over all four, so one good session four weeks ago suppressed the
  // banner for a lifter who had since fallen back and stuck: range 5-8, a session at 185x8 then
  // three at 185x5, and the plateau went unreported because of the 8 he could no longer do.
  // Reps sliding backwards at a flat weight is a stall in the plainest sense.
  const earnedTheJump = !!range && range.high > 0 && (recentRaw[0]?.topReps || 0) >= range.high;
  if (weightFlat && !progressed && e1rmNotProgressing && !earnedTheJump) {
    const dl = unit === "lbs" ? Math.round((maxTop * 0.9) / 5) * 5 : Math.round((maxTop * 0.9) / 2.5) * 2.5;
    const weeks = Math.floor(spanDays / 7);
    return {
      stalled: true, kind: "stall",
      sessions: recent.length,
      topWeight: maxTop,
      deloadWeight: dl,
      title: "Plateau detected",
      reason: `No gain in weight or reps at ${maxTop} ${unit} in ${weeks} weeks`,
      suggestion: `Try a deload: drop to ~${dl} ${unit} and rebuild with clean reps`,
    };
  }
  return { stalled: false };
}


// Progressive overload — double progression model
// Returns { type, weight, reps, note, deltaWeight, deltaReps, reason }
// The smallest jump a real gym can make. Everything else snaps to a multiple of this.
function plateStep(unit) { return unit === "lbs" ? 5 : 2.5; }


// How much to add, scaled to the load. A flat +5 lb is ~1.5% on a 315 deadlift (too timid, you
// stall on the calendar not the bar) and 20% on a 25 lb lateral raise (impossible to sustain).
// ~2.5% per session is the standard week-to-week jump; snap it to a real plate and clamp so the
// suggestion never becomes a 4-plate leap on a heavy lift.
function loadIncrement(weight, unit) {
  const step = plateStep(unit);
  const snapped = Math.round((weight * 0.025) / step) * step;
  return Math.max(step, Math.min(step * 4, snapped));
}


// The last N sessions of one exercise, newest first, reduced to the set at `setIndex` (falling
// back to that session's last working set). This is what makes the engine trend-aware instead of
// judging everything off a single previous session — without it, three failed attempts at the same
// weight each produce the same cheerful "+5" and the user never gets told to back off.
function getExerciseTrend(store, exName, unit, setIndex = 0, n = 4) {
  const out = [];
  const dates = Object.keys(store.history || {}).sort().reverse();
  const todayMs = new Date(dKey() + "T12:00:00").getTime();
  for (const d of dates) {
    if (out.length >= n) break;
    for (const sess of Object.values(store.history[d] || {})) {
      const ex = sess.exercises?.find(e => e.name === exName);
      if (!ex) continue;
      const working = (ex.sets || []).filter(s => s.type !== "warmup" &&
        (s.done === true || (s.done === undefined && parseFloat(s.reps) > 0)));
      if (!working.length) continue;
      const s = working[setIndex] || working[working.length - 1];
      const w = cvt(parseFloat(s.weight) || 0, sess.unit || "lbs", unit);
      if (!w) continue;
      const rpe = parseFloat(s.rpe);
      out.push({ date: d, w, r: parseFloat(s.reps) || 0, rpe: (!isNaN(rpe) && rpe > 0) ? rpe : null,
        daysSince: Math.max(0, Math.floor((todayMs - new Date(d + "T12:00:00").getTime()) / 86400000)) });
      break;
    }
  }
  return out;
}

// `opts.ignoreDeload` is set when the lifter tapped "Keep pushing" on this exercise's plateau or
// layoff banner. That answer has to reach the per-set chips too: dismissing the banner while every
// row still says "drop 10%" leaves the screen arguing with the choice just made. The verdict is
// unchanged; this only skips the two deload branches and falls through to normal progression.
function suggestNextSet(store, exName, repsTarget, unit, setIndex = 0, opts = {}) {
  if (!isLiftExercise(exName)) return null;
  const last = getLastExerciseSession(store, exName);
  if (!last) return null;

  const range = parseRepRange(repsTarget);
  const lastInUserUnit = last.sets.map(s => ({ w: cvt(s.w, last.unit, unit), r: s.r }));
  const setMatch = lastInUserUnit[setIndex] || lastInUserUnit[lastInUserUnit.length - 1];
  if (!setMatch || !setMatch.w) return null;

  const lastWeight = setMatch.w;
  const lastReps = setMatch.r;
  const step = plateStep(unit);
  const inc = loadIncrement(lastWeight, unit);
  const trend = getExerciseTrend(store, exName, unit, setIndex, 4);
  const lastRpe = trend[0]?.rpe ?? null;
  // RPE 9.5+ is a grinder — at or next to failure. Adding load on top of that is how people get
  // hurt and how a program stalls; consolidate instead. RPE <=6.5 means there was plenty left.
  const grinder = lastRpe != null && lastRpe >= 9.5;
  const easy = lastRpe != null && lastRpe <= 6.5;
  // On light isolation work the smallest plate is a huge relative jump (5 lb on a 20 lb raise is
  // 25%). Earn it with reps first, and only jump once you're clear of the top of the range.
  const jumpIsBig = lastWeight > 0 && (step / lastWeight) > 0.10;

  // A break off this lift — and a stall — come from ONE verdict, the one the banner reads. The
  // chips used to have their own 14-day layoff rule while the banner had none, so a lifter back
  // after a fortnight saw "deload" on every row and no explanation above them. It is 21 days now
  // (Mo: "3 weeks of no workout"), and the chip's weight follows the verdict's fraction, so a long
  // layoff takes the same 20% off every row that it takes off the banner's top set.
  const verdict = opts.ignoreDeload ? { stalled: false } : detectDeloadNeeded(store, exName, unit, repsTarget);
  if (verdict.stalled && verdict.kind === "layoff") {
    const frac = verdict.deloadWeight / verdict.topWeight;
    const dl = Math.max(step, Math.round((lastWeight * frac) / step) * step);
    return {
      type: "deload",
      weight: dl,
      reps: range ? range.low : lastReps,
      note: "Deload (off " + verdict.daysOff + "d)",
      deltaWeight: dl - lastWeight,
      reason: "Back after a break — start lighter",
    };
  }

  // STALL — ONE verdict for the whole exercise, shared with the plateau banner.
  //
  // This used to run its own test per SET INDEX: "has this row gained reps since three sessions
  // ago". Two rows of the same exercise therefore reached opposite conclusions routinely — set 1
  // steady at 12 reps said "deload to 35" while set 2, which had gone 11 → 12, said "40x13" in the
  // row directly below. Whether you have plateaued is a fact about the lift; asking it once and
  // handing every row the same answer is the only way the screen can be coherent.
  //
  // Still gated on `range` for the reason the per-set version was: without a target there is
  // nothing to be stuck short of. `detectDeloadNeeded` re-checks the exercise-wide progress
  // signals (total reps and volume, not just the top set), so a lifter adding reps anywhere in the
  // run is never told to back off.
  if (range && verdict.stalled) {
    // Scale from THIS set's own weight rather than the exercise's top weight — on a descending or
    // drop-set arrangement a single flat number for every row would be a different workout, not a
    // deload of the one being done.
    const dl = Math.max(step, Math.round((lastWeight * 0.9) / step) * step);
    return {
      type: "deload",
      weight: dl,
      reps: range.high,
      note: `−${+(lastWeight - dl).toFixed(1)} ${unit}`,
      deltaWeight: dl - lastWeight,
      reason: `${verdict.reason} — drop 10% and build back`,
    };
  }

  // Double progression — judged PER-SET against the matching set from last session.
  // Old logic checked `every set hit the range top`, which meant a fatigued last set
  // (e.g. 5 reps on a 6-8 range) blocked the suggestion to add weight on set 1 — even
  // when set 1 cleanly hit 8 last time. Real progression is per-set.
  if (range) {
    const setHitTop = lastReps >= range.high;
    // Hit the top but it was a grinder — bank the rep quality before adding load.
    if (setHitTop && grinder) {
      return {
        type: "match",
        weight: lastWeight,
        reps: lastReps,
        note: "repeat",
        deltaReps: 0,
        reason: `Last one was an RPE ${lastRpe} grind — repeat it before adding weight`,
      };
    }
    // Light isolation work: keep earning reps until you're clearly past the top of the range,
    // because the smallest jump available is a >10% increase in load.
    if (setHitTop && jumpIsBig && lastReps < range.high + 2) {
      const target = Math.min(range.high + 2, lastReps + 1);
      return {
        type: "reps",
        weight: lastWeight,
        reps: target,
        note: "same weight",
        deltaReps: target - lastReps,
        reason: `+${step} ${unit} is a big jump here — get ${target} first`,
      };
    }
    if (setHitTop) {
      // The matching set hit the top of the range last time → add weight.
      // If they went way past the top (e.g. 15 reps on a 5-8 range), bump weight
      // but keep reps realistic instead of dropping all the way to range.low.
      const overshoot = lastReps - range.high;
      if (overshoot >= 4) {
        return {
          type: "weight",
          weight: lastWeight + inc,
          reps: Math.max(range.high, lastReps - 2),
          note: `+${inc} ${unit}`,
          deltaWeight: inc,
          reason: `Way above target reps — add ${inc} ${unit}, keep reps high`,
        };
      }
      // Plenty left in the tank — take a double jump rather than creeping.
      const bump = easy ? Math.min(step * 4, inc * 2) : inc;
      return {
        type: "weight",
        weight: lastWeight + bump,
        reps: range.low,
        note: `+${bump} ${unit}`,
        deltaWeight: bump,
        reason: easy
          ? `Hit ${range.high} at RPE ${lastRpe} — add ${bump} ${unit}`
          : `Hit ${range.high} on this set — add ${bump} ${unit}`,
      };
    } else {
      // Same weight, push for more reps — but never suggest a jump of more than 2 reps
      // over last session ("did 8 → do 14" isn't progression advice). If the program's
      // range starts far above what they did, build toward it gradually.
      // A 0-rep "last session" carries no information — getLastExerciseSession accepts a set
      // ticked done with a blank reps box, and `parseFloat("") || 0` makes it 0. The `lastReps + 2`
      // cap then wins the min() and the app advises "Build toward 8 — aim for 2". Same family as
      // the sim_deload0 fix, which guarded detectDeloadNeeded and left this path alone: when
      // there's no real rep count, start at the bottom of the range instead of two above nothing.
      // ONE rep at a time (Mo, Dec 7): it used to jump straight to the bottom of the range, up to
      // +2 — 230×10 on a 12–15 day read "230×12" — and one more clean rep is the honest next step.
      const target = lastReps > 0 ? Math.min(range.high, lastReps + 1) : range.low;
      return {
        type: "reps",
        weight: lastWeight,
        reps: target,
        note: `same weight`,
        deltaReps: target - lastReps,
        reason: target > lastReps
          ? (target < range.low ? `Build toward ${range.low} — aim for ${target}` : `Push for ${target} reps`)
          : `Match last session`,
      };
    }
  }

  // No range: simple bump on +2 reps — unless it was a grind, or the only available jump is
  // disproportionate to the load (same reasoning as the ranged path above).
  if (lastReps >= 10 && !grinder && !jumpIsBig) {
    return {
      type: "weight",
      weight: lastWeight + inc,
      reps: Math.max(lastReps - 2, 5),
      note: `+${inc} ${unit}`,
      deltaWeight: inc,
      reason: `Strong last time — add ${inc} ${unit}`,
    };
  }
  if (lastReps >= 10 && grinder) {
    return {
      type: "match",
      weight: lastWeight,
      reps: lastReps,
      note: "repeat",
      deltaReps: 0,
      reason: `RPE ${lastRpe} last time — repeat before adding weight`,
    };
  }
  return {
    type: "match",
    weight: lastWeight,
    reps: lastReps + 1,
    note: `+1 rep`,
    deltaReps: 1,
    reason: `Push for one more rep`,
  };
}


// ★ THIS WEEK SO FAR VS YOUR USUAL WEEK BY THIS POINT — the Training load box (Mo, Dec 16).
// History: an acute:chronic ratio (swung 0.2 -> 1.4 -> 0.6 on ordinary weeks, read "Spike" on a
// rest day), then "last 7 days vs your usual week" (Dec 13). Mo, Dec 16: "Last 7 days changes,
// tomorrow I'll have a different number" — a rolling window drops a workout every morning, so the
// number could fall overnight on a rest day with nothing done. Now it is the calendar week, the
// same Monday-Sunday week as the streak:
//   * thisWeek: working volume since Monday, today included. It can only go UP between Mondays.
//   * usualByNow: what your usual week had done by this weekday (average of your last LOAD_WEEKS
//     full weeks, each counted only up to the same weekday). Comparing a Wednesday against a whole
//     week would read "much lighter" every Monday-Thursday.
//   * usualWeek: the usual full week, for context.
//   * pct: (thisWeek - usualByNow) as a share of a FULL usual week. Dividing by usualByNow instead
//     makes Monday explode: one session against a usual Monday of a tenth of a week is +900%.
//     As a share of the week, one session reads as one session. On Sunday, once that day's
//     session (if any) is logged, it equals the old week-vs-week comparison.
// Both baselines change ONCE A WEEK, on Monday (usualByNow also steps as the weekday advances,
// which is the honest "your usual week would have done more by now"). Weeks before your first
// workout in the window don't count. Null until a real baseline (>= 3 weeks, >= 4 sessions).
const LOAD_WEEKS = 6;
function weeklyLoadComparison(store, unit = "lbs") {
  const hist = store?.history || {};
  const nd = new Date();
  const todayNoon = new Date(nd.getFullYear(), nd.getMonth(), nd.getDate(), 12).getTime();
  // Monday of this week at local noon (getDay: 0 = Sunday).
  const mon = new Date(todayNoon); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const weekStart0 = mon.getTime();
  const dayIdx = (new Date(todayNoon).getDay() + 6) % 7;   // 0 = Monday … 6 = Sunday
  const weeks = new Array(LOAD_WEEKS).fill(0);   // weeks[0] = last week, weeks[5] = six weeks ago
  const weeksNow = new Array(LOAD_WEEKS).fill(0); // same weeks, counted only up to today's weekday
  let thisWeek = 0, sessionsWeek = 0, baseSessions = 0, earliestWeek = -1, nonLiftWeek = false;
  // Working-set counts on the same windows, for a bodyweight-only lifter (pull-ups, push-ups, dips),
  // whose lifting VOLUME is 0 every week — so the box never appeared for them (Dec 13).
  const weeksS = new Array(LOAD_WEEKS).fill(0), weeksNowS = new Array(LOAD_WEEKS).fill(0);
  let thisWeekS = 0, sessionsWeekS = 0, baseSessionsS = 0, earliestWeekS = -1;
  // TODAY'S weekday in past weeks is held apart and only counted once you have trained today.
  // Counting it in full made every training-day MORNING read "Behind your usual pace" (a
  // Mon/Wed/Fri lifter at Mon 07:00: 0 against a usual Monday, -33%), then flip back to "on pace"
  // the moment the session was logged (audit, Dec 16). Before today's session you are compared
  // through yesterday; after it, through today.
  const weeksToday = new Array(LOAD_WEEKS).fill(0), weeksTodayS = new Array(LOAD_WEEKS).fill(0);
  let trainedToday = false, trainedTodayS = false;
  for (const [dk, day] of Object.entries(hist)) {
    const d = new Date(dk + "T12:00:00"); const ts = d.getTime();
    if (isNaN(ts)) continue;
    if (ts > todayNoon + 6 * 36e5) continue;   // a future-dated row counts for nothing
    const inWeek = ts >= weekStart0 - 6 * 36e5;
    const wIdx = inWeek ? -1 : Math.floor(Math.round((weekStart0 - ts) / 864e5 - 1) / 7);
    const wd = (d.getDay() + 6) % 7;
    const byNow = wd < dayIdx, isWd = wd === dayIdx;
    const isToday = inWeek && Math.abs(ts - todayNoon) < 6 * 36e5;
    for (const sess of Object.values(day || {})) {
      const v = cvt(sessionVolume(sess), sess.unit || "lbs", unit);
      const nSets = (sess.exercises || []).reduce((t, e) => setKindOf(e.name) === "cardio" ? t
        : t + (e.sets || []).filter(st => (st.done === true || (st.done === undefined && parseFloat(st.reps) > 0)) && st.type !== "warmup").length, 0);
      if (nSets > 0) {
        if (inWeek) { thisWeekS += nSets; sessionsWeekS++; if (isToday) trainedTodayS = true; }
        if (wIdx >= 0 && wIdx < LOAD_WEEKS) { weeksS[wIdx] += nSets; if (byNow) weeksNowS[wIdx] += nSets; else if (isWd) weeksTodayS[wIdx] += nSets; baseSessionsS++; earliestWeekS = Math.max(earliestWeekS, wIdx); }
        else if (wIdx >= LOAD_WEEKS) earliestWeekS = LOAD_WEEKS - 1;
      }
      // A run or a plank day is still a SESSION this week, even though it adds no lifting
      // volume — "0 lbs · 0 sessions" over a week of three runs was false (audit, Dec 13).
      if (inWeek && !(v > 0) && (sess.exercises || []).some(e => (e.sets || []).some(st => (st.done === true || (st.done === undefined && parseFloat(st.reps) > 0)) && st.type !== "warmup"))) {
        sessionsWeek++; nonLiftWeek = true;
      }
      if (!(v > 0)) continue;
      if (inWeek) { thisWeek += v; sessionsWeek++; if (isToday) trainedToday = true; }
      if (wIdx >= 0 && wIdx < LOAD_WEEKS) { weeks[wIdx] += v; if (byNow) weeksNow[wIdx] += v; else if (isWd) weeksToday[wIdx] += v; baseSessions++; earliestWeek = Math.max(earliestWeek, wIdx); }
      else if (wIdx >= LOAD_WEEKS) earliestWeek = LOAD_WEEKS - 1;   // history older than the window: count all six
    }
  }
  // Sets only when the usual weeks hold NO lifting volume, so a lifter with a weighted baseline
  // stays on volume and a set of pull-ups can never switch the box's measure under them. Runs still
  // count as sessions (sessionsWeek already includes them).
  // "No baseline volume" is judged on the six counted weeks only: an old weighted session from
  // before them, or one weighted set this week, must not keep a bodyweight lifter's box hidden.
  const bySets = !weeks.some(v => v > 0) && earliestWeekS >= 0;
  if (bySets) {
    thisWeek = thisWeekS; baseSessions = baseSessionsS; earliestWeek = earliestWeekS;
    for (let i = 0; i < LOAD_WEEKS; i++) { weeks[i] = weeksS[i]; weeksNow[i] = weeksNowS[i]; weeksToday[i] = weeksTodayS[i]; }
    trainedToday = trainedTodayS;
  }
  if (trainedToday) for (let i = 0; i < LOAD_WEEKS; i++) weeksNow[i] += weeksToday[i];
  const counted = earliestWeek + 1;
  if (counted < 3 || baseSessions < 4) return null;
  const usualWeek = weeks.slice(0, counted).reduce((t, v) => t + v, 0) / counted;
  if (!(usualWeek > 0)) return null;
  const usualByNow = weeksNow.slice(0, counted).reduce((t, v) => t + v, 0) / counted;
  const pct = Math.round(((thisWeek - usualByNow) / usualWeek) * 100);
  const dayName = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][dayIdx];
  const band =
    pct <= -40 ? { status: "muchLighter", label: "Well behind your usual week", note: "A light week so far. Fine for a break; a few in a row and you start losing ground." } :
    pct < -15  ? { status: "lighter",     label: "Behind your usual pace",      note: `Less than your usual week had done by ${dayName}.` } :
    pct <= 15  ? { status: "usual",       label: "On your usual pace",          note: `In line with your usual week by ${dayName}.` } :
    pct < 40   ? { status: "heavier",     label: "Ahead of your usual pace",    note: `More than your usual week had done by ${dayName}.` } :
                 { status: "muchHeavier", label: "Well ahead of your usual week", note: "A big week. Fine now and then — if it keeps up, plan a lighter one." };
  return { thisWeek: Math.round(thisWeek), sessionsWeek, nonLiftWeek, usualByNow: Math.round(usualByNow), usualWeek: Math.round(usualWeek),
    dayName, weeksCounted: counted, pct, measure: bySets ? "sets" : "volume", ...band };
}


// ★ ONE LINE THAT SUMMARISES AN EXERCISE'S WORKING SETS, AND IT MUST NOT INVENT A STRAIGHT SET.
// History printed `${count} × ${firstSet.reps} reps · ${topWeight}`, so 185×8, 155×10 (drop),
// 185×6 read "3 × 8 reps · 185 lbs" — three sets of eight at 185, which never happened. Only when
// every set really is the same weight and reps does the compact "N × R reps · W" form tell the
// truth; otherwise the sets are listed in the order performed (capped, with a "+N" for the rest).
// Takes LIVE-shape sets ({weight, reps}) and also tolerates {w, r}. Weights print in the
// session's own unit, which is what the caller passes.
// `kind` is setKindOf's answer ("lift" | "cardio" | "timed"); `true` still means cardio.
function historySetsSummary(sets, unit = "lbs", cap = 4, kind = false) {
  const cardio = kind === true || kind === "cardio";
  const timed = kind === "timed";
  const rows = (sets || []).map(s => ({
    w: parseFloat(s?.weight ?? s?.w) || 0,
    // Cardio stores DISTANCE in the reps field, and 3.1 mi is a real answer — parseInt would
    // print it as 3.
    r: cardio ? (parseFloat(s?.reps ?? s?.r) || 0) : (parseInt(s?.reps ?? s?.r, 10) || 0),
  })).filter(x => x.r > 0 || x.w > 0);
  if (!rows.length) return "";
  const fmtW = (w) => String(Math.round(w * 100) / 100);
  // A cardio set is minutes + distance (the live row labels them "min" and "mi"/"km"), so the
  // strength shape printed a 30-minute 5-mile run as "30×5 lbs".
  if (cardio) {
    const dist = unit === "kg" ? "km" : "mi";
    const one = (x) => [x.w > 0 ? `${fmtW(x.w)} min` : "", x.r > 0 ? `${fmtW(x.r)} ${dist}` : ""].filter(Boolean).join(" · ");
    const shown = rows.slice(0, cap).map(one);
    return shown.join(" / ") + (rows.length > cap ? ` +${rows.length - cap}` : "");
  }
  // A hold stores SECONDS in the reps field, with any added load in weight: "60s · 45s", or
  // "25 lbs × 60s" for a weighted plank. Printing "0×60 reps" read as sixty reps at nothing.
  if (timed) {
    const one = (x) => `${x.w > 0 ? `${fmtW(x.w)} ${unit} × ` : ""}${x.r}s`;
    return rows.slice(0, cap).map(one).join(" · ") + (rows.length > cap ? ` +${rows.length - cap}` : "");
  }
  const same = rows.every(x => x.w === rows[0].w && x.r === rows[0].r);
  if (same) {
    const { w, r } = rows[0];
    return `${rows.length} × ${r || "—"} reps${w > 0 ? ` · ${fmtW(w)} ${unit}` : ""}`;
  }
  const anyW = rows.some(x => x.w > 0);
  const shown = rows.slice(0, cap).map(x =>
    anyW ? (x.w > 0 ? `${fmtW(x.w)}×${x.r}` : `BW×${x.r}`) : `${x.r}`);
  const more = rows.length > cap ? ` +${rows.length - cap}` : "";
  return anyW ? `${shown.join(" · ")}${more} ${unit}` : `${shown.join(" · ")}${more} reps`;
}

export { cardSetParts, historySetsSummary, STALL_WINDOW_DAYS, bestPair, exerciseProgressed, getExerciseSessions, getExerciseTrend, loadIncrement, parseRepRange, plateStep, topSet, calc1RM, detectDeloadNeeded, epley1RM, getLastExerciseSession, getSetPRTypes, historyMaxPRs, isOneSidedBarbell, matchesSession, postWorkoutPayload, progSetCount, progSetsReps, sessionPRNames, sessionVolume, sessionWins, suggestNextSet, weeklyLoadComparison };
