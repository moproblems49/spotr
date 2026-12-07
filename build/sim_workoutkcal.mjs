// WORKOUT CALORIES + MOVE RING (Mo, Dec 7).
// 1. A workout's active calories come from what the WATCH measured in that window — never Seshd's
//    own estimate, one source only, a sample counted by its midpoint — and ride on hrSummary.kcal.
// 2. Seshd writes its volume-based estimate to Apple Health ONLY when no watch is writing heart
//    rate; with a watch the watch already counts the session, and adding ours counted it twice.
import { JSDOM } from "jsdom";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
const BUILD = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
global.window = dom.window;
global.document = dom.window.document;
global.localStorage = dom.window.localStorage;

const T0 = Date.UTC(2026, 11, 7, 17, 0), T1 = T0 + 3600e3;         // a 1-hour workout
const at = (ms, mins = 5) => ({ startDate: new Date(ms).toISOString(), endDate: new Date(ms + mins * 60e3).toISOString() });
const WATCH = { sourceName: "Mo's Apple Watch", sourceId: "com.apple.health.ABC" };
const PHONE = { sourceName: "Mo's iPhone", sourceId: "com.apple.health.XYZ" };
const OWN = { sourceName: "Seshd", sourceId: "com.seshd.app" };
let hrSamples = [], kcalSamples = [], saved = [];
window.Capacitor = { isNativePlatform: () => true, Plugins: { Health: {
  requestAuthorization: async () => ({}),
  readSamples: async (o) => ({ samples: o.dataType === "heartRate" ? hrSamples : o.dataType === "calories" ? kcalSamples : [] }),
  saveSample: async (o) => { saved.push(o); return {}; },
} } };
const { readWorkoutHeartRate, writeWorkoutToHealth } = await import(join(BUILD, "app.mjs"));

// ── 1. calories in the workout window ──
hrSamples = [130, 140, 135, 150].map((v, i) => ({ value: String(v), ...WATCH, ...at(T0 + i * 900e3, 0) }));
kcalSamples = [
  { value: "40", ...WATCH, ...at(T0 + 5 * 60e3) },
  { value: "60", ...WATCH, ...at(T0 + 30 * 60e3) },
  { value: "50", ...WATCH, ...at(T0 + 50 * 60e3) },
  { value: "80", ...WATCH, ...at(T0 - 30 * 60e3) },       // before the workout: not counted
  { value: "70", ...WATCH, ...at(T1 - 2 * 60e3, 10) },    // midpoint after the end: not counted
  { value: "450", ...OWN, ...at(T0, 60) },                // Seshd's own estimate: never counted
  { value: "20", ...PHONE, ...at(T0 + 20 * 60e3) },       // a second, smaller source: dropped
];
const hr = await readWorkoutHeartRate(T0, T1);
check("[control] heart rate still read", hr?.avg === 139, JSON.stringify(hr));
check("calories = the watch's in-window samples only (40+60+50)", hr?.kcal === 150, JSON.stringify(hr));
kcalSamples = [{ value: "450", ...OWN, ...at(T0, 60) }];
const hr2 = await readWorkoutHeartRate(T0, T1);
check("Seshd's own estimate alone is not reported as measured calories", hr2 && hr2.kcal === undefined, JSON.stringify(hr2));

// ── 2. Move ring ──
saved = []; hrSamples = [{ value: "70", ...WATCH, ...at(T0 - 3 * 3600e3, 0) }];
await writeWorkoutToHealth(T0, 3600, 10000, "sid-watch");
check("with a watch writing heart rate, Seshd writes NO calorie estimate", saved.length === 0, JSON.stringify(saved));
saved = []; hrSamples = [];
await writeWorkoutToHealth(T0, 3600, 10000, "sid-phone");
check("phone-only: the estimate is still written (their only Move credit)", saved.length === 1 && saved[0].value === 450, JSON.stringify(saved));
saved = []; hrSamples = [{ value: "70", ...OWN, ...at(T0 - 3600e3, 0) }];
await writeWorkoutToHealth(T0, 3600, 10000, "sid-own");
check("[control] a Seshd-written sample does not count as a watch", saved.length === 1, JSON.stringify(saved));
console.log(`\n${fails === 0 ? "ALL PASS" : fails + " FAIL(S)"}`);
process.exit(fails ? 1 : 0);
