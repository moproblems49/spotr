// "WRIST TEMPERATURE ELEVATED" MUST COME FROM LAST NIGHT, OR NOT AT ALL.
//
// Mo, Dec 10: the profile said wrist temperature elevated, but the watch had not measured it for
// two days (it needs Sleep Focus on). readRecoveryFrom fell back to the newest reading of the last
// 30 days whenever last night had none, so one elevated night kept the flag up indefinitely.
// It also dated readings by their START, which for a sleeping wrist temperature is bedtime — read in
// the evening, last night's reading fell outside the window. This drives the real readRecoveryFrom.
const _ls = new Map();
globalThis.localStorage = { getItem: k => (_ls.has(k) ? _ls.get(k) : null), setItem: (k, v) => _ls.set(k, String(v)), removeItem: k => _ls.delete(k) };
globalThis.window = undefined;
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const { readRecoveryFrom } = await import("./app.mjs");

const DAY = 864e5;
const NOW = new Date(2026, 11, 10, 21, 0).getTime();          // 9pm
const iso = t => new Date(t).toISOString();
// 30 normal nights at 33.0, with the given extra nights appended. Each spans 23:00 -> 07:00.
const night = (daysAgo, v) => {
  const start = new Date(NOW - daysAgo * DAY); start.setHours(23, 0, 0, 0); start.setTime(start.getTime() - DAY);
  return { value: String(v), startDate: iso(start.getTime()), endDate: iso(start.getTime() + 8 * 36e5) };
};
const H = (temps) => ({
  async readSamples({ dataType }) {
    if (dataType === "appleSleepingWristTemperature") return { samples: temps };
    if (dataType === "restingHeartRate") return { samples: [{ value: "55", startDate: iso(NOW - 6 * 36e5), endDate: iso(NOW - 6 * 36e5) }] };
    return { samples: [] };
  },
});
const normal = Array.from({ length: 25 }, (_, i) => night(i + 4, 33.0));

{
  // Last measured 3 nights ago, elevated; nothing since.
  const out = await readRecoveryFrom(H([night(3, 34.2), ...normal]), new Date(NOW));
  check("no reading last night -> no wrist temperature reported", out && out.wristTemp == null, JSON.stringify(out && { t: out.wristTemp, b: out.wristTempBaseline }));
}
{
  // Measured last night (bed 23:00, up 07:00), read at 9pm — its START is 22h old.
  const out = await readRecoveryFrom(H([night(0, 34.2), ...normal]), new Date(NOW));
  check("last night's reading counts even when read in the evening", out && out.wristTemp === 34.2, JSON.stringify(out && { t: out.wristTemp }));
  check("[control] and it is compared to the 30-day normal", out && out.wristTempBaseline === 33, JSON.stringify(out && { b: out.wristTempBaseline }));
}
{
  // Audit, Dec 13: elevated night ended 09:00 yesterday, nothing last night, read at 07:30 today —
  // a rolling 24h window still treated the night before last as "last night".
  const MORNING = new Date(2026, 11, 10, 7, 30).getTime();
  const nb = { value: "34.2", startDate: iso(new Date(2026, 11, 9, 1).getTime()), endDate: iso(new Date(2026, 11, 9, 9).getTime()) };
  const out = await readRecoveryFrom(H([nb, ...normal]), new Date(MORNING));
  check("a morning read does not report the night before last", out && out.wristTemp == null, JSON.stringify(out && { t: out.wristTemp }));
}
console.log(fails ? `FAIL all (${fails})` : "PASS all");
process.exit(fails ? 1 : 0);
