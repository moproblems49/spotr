// TRAINING LOAD IS "THIS WEEK SO FAR VS YOUR USUAL WEEK BY NOW" (Mo, Dec 16).
//
// Before: an acute:chronic ratio that read "Spike" with no workout (Dec 12), then a rolling "last
// 7 days", which dropped an old workout every morning so the number could fall overnight on a rest
// day (Mo, Dec 16). Drives the shipped weeklyLoadComparison over Mo's real daily volumes for every
// day Nov 20 - Dec 20 and pins what the box now promises:
//   * between Mondays, "this week" never goes DOWN (nothing leaves a calendar week);
//   * a rest day never makes it read heavier;
//   * the usual week only changes on Mondays;
//   * one ordinary Monday session does not read "well ahead" (the divide-by-a-tiny-Monday trap).
const RealDate = Date;
let NOW = new RealDate(2026, 11, 12, 15).getTime();
global.Date = class extends RealDate {
  constructor(...a) { if (!a.length) return new RealDate(NOW); return new RealDate(...a); }
  static now() { return NOW; }
};
const _ls = new Map();
globalThis.localStorage = { getItem: k => (_ls.has(k) ? _ls.get(k) : null), setItem: (k, v) => _ls.set(k, String(v)), removeItem: k => _ls.delete(k) };
globalThis.window = undefined;
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const { weeklyLoadComparison } = await import("./app.mjs");

// Mo's real per-day working volume (lbs), Sep 2 - Dec 9 2026.
const VOL = {"2026-09-02":26385,"2026-09-03":21300,"2026-09-04":2600,"2026-09-09":12780,"2026-10-07":9460,"2026-10-12":16735,"2026-10-15":15070,"2026-10-16":18910,"2026-10-19":5980,"2026-10-20":11250,"2026-10-21":8780,"2026-10-27":15790,"2026-10-28":17045,"2026-10-30":39775,"2026-11-02":14235,"2026-11-03":16455,"2026-11-04":15255,"2026-11-06":34605,"2026-11-10":25665,"2026-11-11":16655,"2026-11-12":15180,"2026-11-14":29080,"2026-11-16":20225,"2026-11-17":10025,"2026-11-18":22950,"2026-11-23":14170,"2026-11-29":17920,"2026-12-02":17150,"2026-12-06":23130,"2026-12-07":23200,"2026-12-09":30585};
// One session per day whose volume is exactly that figure: 1 exercise, 1 set, weight x 1 rep.
const history = {};
for (const [dk, v] of Object.entries(VOL)) history[dk] = { [`s${dk}`]: { unit: "lbs",
  exercises: [{ name: "Barbell Bench Press", sets: [{ weight: String(v), reps: "1", done: true, type: "normal" }] }] } };
const store = { history };
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

let prev = null, worstRestRise = 0, weekDropped = [], usualMoved = [];
for (let d = new RealDate(2026, 10, 20, 15); d <= new RealDate(2026, 11, 20, 15); d.setDate(d.getDate() + 1)) {
  NOW = d.getTime();
  const r = weeklyLoadComparison(store, "lbs");
  if (!r) { prev = null; continue; }
  const k = key(d), lift = !!VOL[k];
  if (prev && d.getDay() !== 1) {
    if (!lift) worstRestRise = Math.max(worstRestRise, r.pct - prev.pct);
    if (r.thisWeek < prev.thisWeek) weekDropped.push(k);
    if (r.usualWeek !== prev.usualWeek) usualMoved.push(k);
  }
  console.log(k, lift ? "LIFT" : "    ", String(r.thisWeek).padStart(6), "by now", String(r.usualByNow).padStart(6), "of", String(r.usualWeek).padStart(6), `${r.pct > 0 ? "+" : ""}${r.pct}%`.padStart(5), r.label);
  prev = r;
}
check("a rest day (not a Monday) never reads heavier than the day before", worstRestRise <= 0, `worst rise ${worstRestRise} pts`);
check("between Mondays, this week's number never goes down", !weekDropped.length, weekDropped.join(","));
check("the usual week only changes on a Monday", !usualMoved.length, usualMoved.join(","));
NOW = new RealDate(2026, 11, 12, 15).getTime();
const dec12 = weeklyLoadComparison(store, "lbs");
check("Sat Dec 12: this week is Mon Dec 7 + Wed Dec 9 = 2 sessions, 53,785 lbs", dec12 && dec12.sessionsWeek === 2 && dec12.thisWeek === 53785 && dec12.dayName === "Saturday", JSON.stringify(dec12));
check("usual-by-now never exceeds the usual full week", dec12 && dec12.usualByNow <= dec12.usualWeek, JSON.stringify(dec12));
{
  // One ordinary Monday session must not read "well ahead": dividing by a tiny usual-Monday made
  // a single session +several hundred percent.
  NOW = new RealDate(2026, 11, 14, 15).getTime();
  const h = { ...history, "2026-12-14": { m: { unit: "lbs", exercises: [{ name: "Barbell Bench Press", sets: [{ weight: "20000", reps: "1", done: true, type: "normal" }] }] } } };
  const r = weeklyLoadComparison({ history: h }, "lbs");
  check("one ordinary Monday session is not 'well ahead'", r && r.status !== "muchHeavier", JSON.stringify(r));
  // On a Sunday, once that day's session is logged, by-now IS the whole week, so it reads exactly
  // like a week-vs-week comparison.
  NOW = new RealDate(2026, 11, 13, 15).getTime();
  const hs = { ...history, "2026-12-13": { su: { unit: "lbs", exercises: [{ name: "Barbell Bench Press", sets: [{ weight: "15000", reps: "1", done: true, type: "normal" }] }] } } };
  const s = weeklyLoadComparison({ history: hs }, "lbs");
  check("on a Sunday you trained, usual-by-now equals the usual week", s && s.usualByNow === s.usualWeek, JSON.stringify(s));
}
// A TRAINING-DAY MORNING IS NOT "BEHIND" (audit, Dec 16). Past weeks used to count today's weekday
// in full while this week had nothing logged yet today, so every training morning read -33% and
// flipped back to "on pace" once the session was logged. Mon/Wed/Fri, 10k a session, 6 weeks.
{
  const mwf = {};
  for (let w = 1; w <= 6; w++) for (const off of [0, 2, 4]) {
    const d = new RealDate(2026, 11, 14 - 7 * w + off, 12);
    mwf[key(d)] = { [`m${w}${off}`]: { unit: "lbs", exercises: [{ name: "Barbell Bench Press", sets: [{ weight: "10000", reps: "1", done: true, type: "normal" }] }] } };
  }
  const at = (y, mo, da, h, hist) => { NOW = new RealDate(y, mo, da, h).getTime(); return weeklyLoadComparison({ history: hist }, "lbs"); };
  const mon7 = at(2026, 11, 14, 7, mwf);
  check("[morning] Monday 07:00 before training reads on pace", mon7?.status === "usual", JSON.stringify(mon7));
  const withMon = { ...mwf, "2026-12-14": { t: { unit: "lbs", exercises: [{ name: "Barbell Bench Press", sets: [{ weight: "10000", reps: "1", done: true, type: "normal" }] }] } } };
  const mon18 = at(2026, 11, 14, 18, withMon);
  check("[morning] Monday 18:00 after training reads on pace", mon18?.status === "usual" && mon18.usualByNow === 10000, JSON.stringify(mon18));
  const wed7 = at(2026, 11, 16, 7, withMon);
  check("[morning] Wednesday 07:00 before training reads on pace", wed7?.status === "usual", JSON.stringify(wed7));
  const wedSkip = at(2026, 11, 17, 15, withMon);
  check("[control] skipping Wednesday still reads behind on Thursday", wedSkip && (wedSkip.status === "lighter" || wedSkip.status === "muchLighter"), JSON.stringify(wedSkip));
}
check("[control] no baseline -> no box", weeklyLoadComparison({ history: { "2026-12-10": history["2026-12-09"] } }, "lbs") === null);
{
  // A week of runs is still sessions (audit, Dec 13: it read "0 lbs · 0 sessions").
  NOW = new RealDate(2026, 11, 12, 15).getTime();
  const h2 = { ...history };
  for (const ago of [1, 3]) { const d = new RealDate(NOW); d.setDate(d.getDate() - ago);
    const k = key(d); h2[k] = { ...(h2[k] || {}), [`run${ago}`]: { unit: "lbs", exercises: [{ name: "Treadmill Run", sets: [{ weight: "30", reps: "3", done: true, type: "normal" }] }] } }; }
  const r = weeklyLoadComparison({ history: h2 }, "lbs");
  check("runs count as sessions this week, not as volume", r && r.sessionsWeek === 4 && r.thisWeek === 53785 && r.nonLiftWeek === true, JSON.stringify(r));
}
// BODYWEIGHT-ONLY LIFTERS GET THE BOX, IN SETS (Dec 13). Their volume is 0 every week, so the box
// never appeared. Fixture: pull-ups + push-ups, 3 days a week for 5 weeks, then a bigger last week.
{
  NOW = new RealDate(2026, 11, 12, 15).getTime();
  const bw = (n) => ({ unit: "lbs", exercises: [
    { name: "Pull-Up", sets: Array.from({ length: n }, () => ({ weight: "", reps: "8", done: true, type: "normal" })) },
    { name: "Push-Up", sets: Array.from({ length: n }, () => ({ weight: "", reps: "20", done: true, type: "normal" })) }] });
  const h = {};
  for (let w = 1; w <= 5; w++) for (const off of [0, 2, 4]) {
    const d = new RealDate(2026, 11, 7 - 7 * w + off, 12); h[key(d)] = { [`b${w}${off}`]: bw(3) };   // 6 sets/session, 18/week
  }
  for (const day of [8, 10, 12]) h[key(new RealDate(2026, 11, day, 12))] = { [`n${day}`]: bw(5) };  // 10 sets/session
  const r = weeklyLoadComparison({ history: h }, "lbs");
  check("[bw] a bodyweight-only lifter gets the box", !!r, JSON.stringify(r));
  check("[bw] measured in sets", r && r.measure === "sets", JSON.stringify(r));
  check("[bw] usual week is 18 sets, this week 30", r && r.usualWeek === 18 && r.thisWeek === 30 && r.sessionsWeek === 3, JSON.stringify(r));
  check("[bw] 30 vs 18 reads much heavier", r && r.status === "muchHeavier", r && r.status);
  // One weighted set anywhere keeps a lifter on volume, so the measure can't flip under them.
  const h2 = JSON.parse(JSON.stringify(h)); h2["2026-12-11"] = { w: { unit: "lbs", exercises: [{ name: "Barbell Bench Press", sets: [{ weight: "135", reps: "5", done: true }] }] } };
  const r2 = weeklyLoadComparison({ history: h2 }, "lbs");
  
  // Audit, Dec 13: an OLD weighted session (before the six counted weeks) or one weighted set this
  // week must not hide a bodyweight lifter's box.
  const h3 = JSON.parse(JSON.stringify(h)); h3["2026-08-01"] = { old: { unit: "lbs", exercises: [{ name: "Barbell Bench Press", sets: [{ weight: "135", reps: "5", done: true }] }] } };
  const r3 = weeklyLoadComparison({ history: h3 }, "lbs");
  check("[bw] an old weighted session outside the window keeps sets mode", r3?.measure === "sets" && r3.usualWeek === 15, JSON.stringify(r3));
  const r4 = weeklyLoadComparison({ history: h2 }, "lbs");
  check("[bw] one weighted set this week keeps the box (sets)", r4?.measure === "sets", JSON.stringify(r4));
  // Legacy rows (done undefined, reps present) are sets AND sessions.
  const h5 = JSON.parse(JSON.stringify(h)); for (const k of Object.keys(h5)) for (const sid of Object.keys(h5[k])) for (const e of h5[k][sid].exercises) for (const st of e.sets) delete st.done;
  const r5 = weeklyLoadComparison({ history: h5 }, "lbs");
  check("[bw] legacy rows count sessions too (never 'N sets · 0 sessions')", r5?.thisWeek === 30 && r5.sessionsWeek === 3, JSON.stringify(r5));
  check("[control] Mo's real history is still volume", weeklyLoadComparison(store, "lbs")?.measure === "volume");
}
console.log(fails ? `FAIL all (${fails})` : "PASS all");
process.exit(fails ? 1 : 0);
