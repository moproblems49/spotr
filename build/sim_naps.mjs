// A NAP RECHARGES THE BODY BATTERY.
//
// pickSleepBlock keeps ONE main sleep block, so an afternoon nap used to be thrown away and
// recharged nothing more than sitting still. readRecoveryFrom now records today's naps (sleep
// blocks that START after the main one ended, >= NAP_MIN_MIN long) and restfulHourRecharge — which
// the headline AND the 24h chart both call — credits a napped hour at NAP_RECHARGE_PER_H instead of
// the 2-point resting credit. What this pins:
//   1. the real readRecoveryFrom pipeline turns a 14:00-15:00 watch nap into `naps`, keeps the
//      main night unchanged, and ignores a 12-minute doze;
//   2. that nap raises the headline by the difference between a sleep hour and a resting hour;
//   3. a doze below the minimum changes nothing;
//   4. the chart's last walked point and the headline still agree (they share the function);
//   5. a nap from YESTERDAY credits nothing today.
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://app.test/" });
global.window = dom.window; global.document = dom.window.document;
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.localStorage = dom.window.localStorage;

let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };

const NOW = new Date(2026, 6, 22, 18, 30, 0);
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...a) { if (!a.length) return new RealDate(NOW.getTime()); return new RealDate(...a); }
  static now() { return NOW.getTime(); }
};

const { computeBodyBattery, computeBodyBatteryTimeline, readRecoveryFrom, napBlocks, NAP_RECHARGE_PER_H, REST_RECHARGE_PER_H } = await import("./app.mjs");
const at = (d, h, m = 0) => new RealDate(2026, 6, d, h, m, 0).getTime();
const iso = t => new RealDate(t).toISOString();

// ── 1. The real pipeline: a night, a real nap, a doze. ─────────────────────────────────────
{
  const rows = [];
  const push = (state, a, b) => rows.push({ sleepState: state, startDate: iso(a), endDate: iso(b), value: String((b - a) / 60000) });
  push("light", at(21, 23, 30), at(22, 2)); push("deep", at(22, 2), at(22, 3, 30)); push("light", at(22, 3, 30), at(22, 7));
  push("light", at(22, 14), at(22, 15));        // a real hour-long nap
  push("light", at(22, 17), at(22, 17, 12));    // a 12-minute doze
  const H = { async readSamples({ dataType, startDate, endDate, limit }) {
    if (dataType !== "sleep") return { samples: [] };
    const a = new RealDate(startDate).getTime(), b = new RealDate(endDate).getTime();
    return { samples: rows.filter(x => { const t = new RealDate(x.startDate).getTime(); return t >= a && t <= b; })
      .sort((x, y) => new RealDate(y.startDate) - new RealDate(x.startDate)).slice(0, limit) };
  } };
  const out = await readRecoveryFrom(H, new RealDate(NOW.getTime()));
  check("1a. the main night is still last night", out.sleepEnd === iso(at(22, 7)) && out.sleepHours === 7.5, JSON.stringify({ e: out.sleepEnd, h: out.sleepHours }));
  check("1b. the hour-long nap is recorded", Array.isArray(out.naps) && out.naps.length === 1
    && out.naps[0].start === iso(at(22, 14)) && out.naps[0].minutes === 60, JSON.stringify(out.naps));
  check("1c. the 12-minute doze is not a nap", (out.naps || []).every(n => n.minutes >= 20));
  check("1d. no main block means no naps", napBlocks([{ startMs: at(22, 14), endMs: at(22, 15), minutes: 60 }], null, NOW.getTime()).length === 0);
}

// ── 2-5. The Body Battery, headline and chart. ─────────────────────────────────────────────
const TODAY = "2026-07-22";
const aSet = () => ({ weight: "185", reps: "8", done: true, type: "normal" });
const session = (n, endMs) => ({ dayName: "AM Lift", unit: "lbs", duration: 3600, finishedAt: endMs,
  exercises: Array.from({ length: Math.ceil(n / 4) }, (_, i) => ({ name: `Ex${i}`, sets: Array.from({ length: Math.min(4, n - i * 4) }, aSet) })) });
// Busy hours everywhere EXCEPT the nap hour, so only that hour can earn a recharge and the
// difference is exactly what the nap is worth.
const hourly = {};
for (let h = 7; h <= 17; h++) hourly[h] = { steps: 900, kcal: 80 };
hourly[14] = { steps: 0, kcal: 0 };
const build = (naps) => ({
  history: { [TODAY]: { s1: session(24, at(22, 10)) } },
  recovery: { recoveryScore: 0.7, sleepHours: 7.5, sleepStart: iso(at(21, 23, 30)), sleepEnd: iso(at(22, 7)), naps },
  activity: { date: TODAY, steps: 9000, activeKcal: 800 },
  activityHourly: hourly, activityHourlyDate: TODAY,
});
const base = computeBodyBattery(build(undefined));
const napped = computeBodyBattery(build([{ start: iso(at(22, 14)), end: iso(at(22, 15)), minutes: 60 }]));
const dozed = computeBodyBattery(build([{ start: iso(at(22, 14)), end: iso(at(22, 14, 10)), minutes: 10 }]));
const yday = computeBodyBattery(build([{ start: iso(at(21, 14)), end: iso(at(21, 15)), minutes: 60 }]));
console.log("no nap", base.level, "rest", base.restRecharge, "| nap", napped.level, "rest", napped.restRecharge);
const expect = NAP_RECHARGE_PER_H - REST_RECHARGE_PER_H;
check(`2. an hour-long nap is worth ${expect} more than sitting still`, napped.level - base.level === expect,
  `no nap ${base.level}, nap ${napped.level}`);
check("3. a 10-minute slice of an hour earns no more than resting", dozed.level === base.level, `${dozed.level} vs ${base.level}`);
check("5. yesterday's nap credits nothing today", yday.level === base.level, `${yday.level} vs ${base.level}`);
{
  // Agreement is measured on the SECOND-to-last point: the last one is pinned to the headline
  // by construction, so comparing through it can only ever report agreement.
  const tl = computeBodyBatteryTimeline(build([{ start: iso(at(22, 14)), end: iso(at(22, 15)), minutes: 60 }]));
  const pts = (Array.isArray(tl) ? tl : (tl.points || [])).filter(p => p.ts <= NOW.getTime());
  const hr18 = pts.find(p => p.ts === at(22, 18));
  const RealNow = NOW.getTime();
  NOW.setTime(at(22, 18));
  const head18 = computeBodyBattery(build([{ start: iso(at(22, 14)), end: iso(at(22, 15)), minutes: 60 }])).level;
  NOW.setTime(RealNow);
  check("4. the chart and the headline agree after a nap (18:00 point)", hr18 && Math.abs(hr18.level - head18) <= 1,
    JSON.stringify({ chart: hr18?.level, head: head18 }));
  const p14 = pts.find(p => p.ts === at(22, 14)), p15 = pts.find(p => p.ts === at(22, 15));
  check("4b. the chart climbs a nap-sized step across the nap hour", p14 && p15 && p15.level - p14.level >= NAP_RECHARGE_PER_H - 2, JSON.stringify({ p14: p14?.level, p15: p15?.level }));
}
// ── 6. A nap with awake gaps inside it is credited for the minutes ASLEEP, not its span. ──
// Audit, Dec 9: 30 asleep minutes spread over 12:00-16:40 read as a 4.7h nap worth +23.
{
  const spread = computeBodyBattery(build([{ start: iso(at(22, 12)), end: iso(at(22, 16, 40)), minutes: 30 }]));
  check("6. 30 minutes asleep spread over 4.7h is worth about +4, not +23", spread.level - base.level <= 3,
    `no nap ${base.level}, spread nap ${spread.level}`);
}
// ── 7. A nap on a day with NO step data still counts (the sick day), and the chart agrees. ──
{
  const noSteps = (naps) => ({ ...build(naps), activityHourly: undefined, activityHourlyDate: undefined, activity: undefined });
  const b0 = computeBodyBattery(noSteps(undefined)).level;
  const nap = [{ start: iso(at(22, 13)), end: iso(at(22, 15)), minutes: 120 }];
  const b1 = computeBodyBattery(noSteps(nap)).level;
  check("7a. a 2-hour nap raises the battery with no step data at all", b1 - b0 >= 10, `${b0} -> ${b1}`);
  const tl = computeBodyBatteryTimeline(noSteps(nap));
  const pts = (Array.isArray(tl) ? tl : (tl.points || []));
  const p18 = pts.find(p => p.ts === at(22, 18));
  const keep = NOW.getTime(); NOW.setTime(at(22, 18));
  const h18 = computeBodyBattery(noSteps(nap)).level; NOW.setTime(keep);
  check("7b. chart and headline agree on a no-steps nap day", p18 && Math.abs(p18.level - h18) <= 1, JSON.stringify({ chart: p18?.level, head: h18 }));
}
// ── 8. Mo's day (Dec 10): woke at the morning charge after a short night, napped 8:45-10:45.
// The nap must lift him ABOVE the morning charge; still hours alone must not. Read at 15:30. ──
{
  const keep = NOW.getTime(); NOW.setTime(at(22, 15, 30));
  const quiet = {}; for (let h = 5; h <= 15; h++) quiet[h] = { steps: 30, kcal: 5 };   // a still day
  const day = (naps) => ({ history: {},
    recovery: { recoveryScore: 0.05, sleepHours: 6, sleepStart: iso(at(21, 23, 4)), sleepEnd: iso(at(22, 5)), naps },
    activity: { date: TODAY, steps: 2946, activeKcal: 311 }, activityHourly: quiet, activityHourlyDate: TODAY });
  const still = computeBodyBattery(day(undefined));
  const napped = computeBodyBattery(day([{ start: iso(at(22, 8, 45)), end: iso(at(22, 10, 45)), minutes: 120 }]));
  console.log("still day", JSON.stringify({ l: still.level, c0: still.charge0, r: still.restRecharge }),
    "| napped", JSON.stringify({ l: napped.level, c0: napped.charge0, r: napped.restRecharge, n: napped.napRecharge }));
  check("8a. still hours alone never lift you above the morning charge", still.level <= still.charge0, `${still.level} vs ${still.charge0}`);
  check("8b. a 2-hour nap lifts you ABOVE the morning charge", napped.level > napped.charge0, `${napped.level} vs ${napped.charge0}`);
  check("8c. the nap is reported separately from rest", napped.napRecharge > 0, JSON.stringify(napped));
  check("8d. the parts add up to the number", napped.charge0 - napped.baselineDrain - napped.workoutDrain - napped.activityDrain + napped.restRecharge + napped.napRecharge === napped.level, JSON.stringify(napped));
  const tl = computeBodyBatteryTimeline(day([{ start: iso(at(22, 8, 45)), end: iso(at(22, 10, 45)), minutes: 120 }]));
  const pts = Array.isArray(tl) ? tl : (tl.points || []);
  check("8e. the chart marks the nap hours as a nap (sleep colour)", pts.some(p => p.phase === "nap"), JSON.stringify(pts.map(p => p.phase)));
  const peak = Math.max(...pts.filter(p => p.ts >= at(22, 5)).map(p => p.level));
  check("8f. the chart rises above the morning charge too", peak > napped.charge0, `peak ${peak} vs ${napped.charge0}`);
  const sec = pts.filter(p => p.ts < NOW.getTime()).slice(-1)[0];
  const k2 = NOW.getTime(); NOW.setTime(sec.ts);
  const head = computeBodyBattery(day([{ start: iso(at(22, 8, 45)), end: iso(at(22, 10, 45)), minutes: 120 }])).level;
  NOW.setTime(k2);
  check("8g. chart and headline agree after a nap above the morning charge", Math.abs(sec.level - head) <= 1, JSON.stringify({ chart: sec.level, head }));
  NOW.setTime(keep);
}
// ── 9. With NO trusted sleep window (estimated wake), a nap still counts but stays capped at the
// morning charge: the two models start that day at different hours, and lifting the cap let them
// drift 9 points apart (audit, Dec 10). ──
{
  const keep = NOW.getTime(); NOW.setTime(at(22, 15, 30));
  const quiet = {}; for (let h = 5; h <= 15; h++) quiet[h] = { steps: 30, kcal: 5 };
  const day = { history: {}, recovery: { recoveryScore: 0.05, sleepHours: 6,
      naps: [{ start: iso(at(22, 8, 45)), end: iso(at(22, 10, 45)), minutes: 120 }] },
    activity: { date: TODAY, steps: 2946, activeKcal: 311 }, activityHourly: quiet, activityHourlyDate: TODAY };
  const bb = computeBodyBattery(day);
  check("9a. no trusted window: the nap never lifts you above the morning charge", bb.level <= bb.charge0 && !bb.napRecharge, JSON.stringify(bb));
  const tl = computeBodyBatteryTimeline(day); const pts = Array.isArray(tl) ? tl : (tl.points || []);
  check("9b. ...and the chart does not either", pts.filter(p => p.ts >= at(22, 7)).every(p => p.level <= bb.charge0), JSON.stringify(pts.map(p => p.level)));
  NOW.setTime(keep);
}
console.log(fails ? `FAIL all (${fails})` : "PASS all");
process.exit(fails ? 1 : 0);
