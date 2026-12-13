// WEEKLY REVIEW WAITS FOR A WEEK OF TRAINING (Mo, Nov 28).
// A brand-new account got its first review on day one, written from one session, and it read as a
// stale summary of a week still in progress. trainedForAWeek is the gate the generator uses.
const _ls = new Map();
globalThis.localStorage = { getItem: k => (_ls.has(k) ? _ls.get(k) : null), setItem: (k, v) => _ls.set(k, String(v)), removeItem: k => _ls.delete(k) };
globalThis.window = undefined;
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const { trainedForAWeek, nextReviewLabel, buildCoachContext } = await import("./app.mjs");
const { fmtWorkoutDuration } = await import("../src/engine/core.js");
const dk = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const NOW = new Date(2026, 10, 29, 9, 0).getTime();           // a Sunday morning, local
const day = n => dk(NOW - n * 864e5);
const hist = (...ago) => Object.fromEntries(ago.map(n => [day(n), { ["s" + n]: { exercises: [] } }]));
check("[control] no history -> no review", trainedForAWeek({ history: {} }, NOW) === false);
check("first session today -> no review", trainedForAWeek({ history: hist(0) }, NOW) === false);
check("first session 6 days ago -> no review yet", trainedForAWeek({ history: hist(6, 2, 0) }, NOW) === false);
check("first session exactly 7 days ago -> review", trainedForAWeek({ history: hist(7, 1) }, NOW) === true);
check("long history -> review", trainedForAWeek({ history: hist(60, 30, 2) }, NOW) === true);
check("an empty day key does not count as training", trainedForAWeek({ history: { [day(30)]: {}, [day(1)]: { s: {} } } }, NOW) === false);
// "0bad" sorts BEFORE every real key, so without the guard it becomes the first day, yields NaN
// days and blocks the review forever. Expecting TRUE is what makes this check able to fail.
check("a malformed key is ignored, not crashed on", trainedForAWeek({ history: { "0bad": { s: {} }, [day(30)]: { s: {} } } }, NOW) === true);
// 23:00 seven local days ago still counts as seven days (local-day comparison, not instants).
const late = new Date(NOW - 7 * 864e5); late.setHours(23, 0, 0, 0);
check("a late-evening first session seven days ago counts", trainedForAWeek({ history: { [dk(late.getTime())]: { s: {} } } }, NOW) === true);

// NEXT REVIEW LABEL (Muse, Nov 29): the header promised "Sunday" while the gate above held the
// review until first-day + 7. The label is that rule turned into a date. NOW is a Sunday.
const wkNow = day(0);                                           // NOW is Sunday, so today is the week key
const rv = (weekKey) => ({ weekKey, date: weekKey, summary: "x", actions: [] });
check("[next] first session 6 days ago, Sunday -> tomorrow, not today",
  nextReviewLabel({ history: hist(6, 2), weeklyReview: rv(day(7)) }, NOW) === "tomorrow",
  nextReviewLabel({ history: hist(6, 2), weeklyReview: rv(day(7)) }, NOW));
check("[next] trained a while, stale review on Sunday -> today",
  nextReviewLabel({ history: hist(30, 1), weeklyReview: rv(day(7)) }, NOW) === "today");
const wed = NOW + 3 * 864e5;
const curLabel = nextReviewLabel({ history: hist(30, 1), weeklyReview: rv(wkNow) }, wed);
check("[next] this week's review exists, Wednesday -> next Sunday by name",
  curLabel === new Date(NOW + 7 * 864e5).toLocaleDateString(undefined, { weekday: "long" }), curLabel);
check("[next] stale review but no training this week -> waits for a workout",
  nextReviewLabel({ history: hist(30, 20), weeklyReview: rv(day(7)) }, NOW) === "after your next workout");
// DURATION: a timer left running is unknown, not 25h 39m.
check("[dur] 25h 39m forgotten timer -> unknown", fmtWorkoutDuration(92369) === null);
check("[dur] 25 seconds -> <1m", fmtWorkoutDuration(25) === "<1m");
check("[dur] 1h 12m", fmtWorkoutDuration(72 * 60) === "1h 12m");
check("[dur] minutes-only form", fmtWorkoutDuration(72 * 60, { hours: false }) === "72m");
check("[dur] zero/missing -> unknown", fmtWorkoutDuration(0) === null && fmtWorkoutDuration(undefined) === null);

// THE REVIEW MUST KNOW WHICH SESSIONS ARE THE REVIEWED WEEK (Muse, Dec 2). It called a 3-session
// prior week "single-session" (it only had the previous review's text) and counted a lower day
// from before the window as one of "three straight lower sessions". Real clock: buildCoachContext
// reads Date.now(), so the fixture is built from it too.
{
  const T = Date.now(), k = n => dk(T - n * 864e5);
  const sess = (name, ex) => ({ dayName: name, unit: "lbs", exercises: [{ name: ex, sets: [{ weight: "100", reps: "5", done: true, type: "normal" }] }] });
  const history = {
    [k(9)]: { a: sess("Lower A", "Barbell Back Squat"), b: sess("Upper A", "Barbell Bench Press") },
    [k(8)]: { c: sess("Push A", "Barbell Bench Press") },
    [k(4)]: { d: sess("Lower B", "Front Squat") }, [k(1)]: { e: sess("Lower C", "Barbell Back Squat") },
  };
  const ctx = buildCoachContext({ history, prEvents: [], bodyLog: [], weeklyTarget: 3 }, "lbs");
  check("[ctx] prior week is counted from history", ctx.priorWeekStats && ctx.priorWeekStats.sessions === 3, JSON.stringify(ctx.priorWeekStats));
  check("[ctx] reviewed week is 2 sessions", ctx.weekStats.sessions === 2, JSON.stringify(ctx.weekStats));
  const inWk = ctx.recentSessions.filter(r => r.inReviewedWeek).map(r => r.name).sort();
  check("[ctx] sessions are tagged in/out of the reviewed week", JSON.stringify(inWk) === '["Lower B","Lower C"]' && ctx.recentSessions.some(r => r.inReviewedWeek === false), JSON.stringify(ctx.recentSessions.map(r => [r.name, r.inReviewedWeek])));
}
// ONE PR DEFINITION (Muse, Dec 13): the Review's prsThisWeek must come from HISTORY, the same
// reconstruction Friends Activity reads — not the stored pr_events log, which drifts after edits
// and imports. Fixture: real PRs in history, a stored log that is empty plus one stale event.
{
  const T = Date.now(), k = n => dk(T - n * 864e5);
  const s1 = (w) => ({ dayName: "Upper", unit: "lbs", exercises: [{ name: "Barbell Bench Press", sets: [{ weight: String(w), reps: "5", done: true, type: "normal" }] }, { name: "Barbell Row", sets: [{ weight: String(w - 50), reps: "8", done: true, type: "normal" }] }] });
  const history = { [k(20)]: { a: s1(200) }, [k(2)]: { b: s1(210) } };
  const ctx = buildCoachContext({ history, prEvents: [{ date: k(1), sid: "gone", name: "Deadlift", weightLbs: 400 }], bodyLog: [], weeklyTarget: 3 }, "lbs");
  const lifts = (ctx.prsThisWeek || []).map(p => p.lift).sort();
  check("[pr] Review PRs come from history (bench + row), not the stored log", JSON.stringify(lifts) === '["Barbell Bench Press","Barbell Row"]', JSON.stringify(ctx.prsThisWeek));
}
console.log(`\n${fails === 0 ? "ALL PASS" : fails + " FAIL(S)"}`);
process.exit(fails ? 1 : 0);
