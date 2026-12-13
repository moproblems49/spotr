// The grey "last time" hint for a CARDIO row after a lbs <-> kg switch. A cardio set is minutes +
// distance; getPrev used to convert the minutes as a weight (30 min -> "13.6") and left the
// distance in the old unit. Minutes must never convert; distance follows mi <-> km.
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { getPrev } = await import("./app.mjs");
let fail = 0; const ok = (m, c, d = "") => { console.log((c ? "PASS " : "FAIL ") + m + (d ? " — " + d : "")); if (!c) fail++; };
const hist = (unit) => ({ "2026-12-01": { a: { unit, exercises: [
  { name: "Treadmill Run", sets: [{ weight: "30", reps: "3", done: true }] },
  { name: "Barbell Bench Press", sets: [{ weight: "225", reps: "5", done: true }] },
] } } });
let p = getPrev({ history: hist("lbs") }, "Treadmill Run", 0, "kg");
ok("cardio minutes do not convert (lbs -> kg)", p && Number(p.w) === 30, JSON.stringify(p));
ok("cardio distance 3 mi -> 4.83 km", p && p.r === "4.83", JSON.stringify(p));
p = getPrev({ history: hist("kg") }, "Treadmill Run", 0, "lbs");
ok("cardio 3 km -> 1.86 mi, minutes kept", p && Number(p.w) === 30 && p.r === "1.86", JSON.stringify(p));
p = getPrev({ history: hist("lbs") }, "Treadmill Run", 0, "lbs");
ok("[control] same unit is unchanged", p && String(p.w) === "30" && String(p.r) === "3", JSON.stringify(p));
p = getPrev({ history: hist("lbs") }, "Barbell Bench Press", 0, "kg");
ok("[control] a lift still converts its weight", p && Math.abs(p.w - 102.1) < 0.2 && String(p.r) === "5", JSON.stringify(p));
console.log(fail ? "FAIL all" : "PASS all"); process.exit(fail ? 1 : 0);
