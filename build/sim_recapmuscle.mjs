// "Most trained" on the Monday recap. Muse's real Nov 30-Dec 6 week read "Core" because legs were
// split into four muscles (~30 sets) against core's one (~14). recapGroupOf groups them, and the
// check counts the SHIPPED grouping over a real week's exercise names.
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
const { recapGroupOf } = await import("./app.mjs");
const { getMuscle } = await import("../src/engine/exercises.js");
let fail = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
// Muse's week (exercise name -> sets), taken from her workout_history Nov 30-Dec 6.
const week = [
  ["Deadlift",3],["Hack Squat (Machine)",3],["Leg Extension",3],["Lying Leg Curl",3],["Seated Calf Raise",3],
  ["Barbell Back Squat",3],["Romanian Deadlift",3],["Leg Press",3],["Seated Leg Curl",3],["Standing Calf Raise",3],
  ["Cable Crunch",3],["Hanging Leg Raise",3],["Russian Twist",3],["Plank",3],["Side Plank",2],
  ["Treadmill Run",1],["Rowing Machine",1],
  ["Barbell Bench Press",3],["Incline DB Press",3],["Barbell Row",3],["Overhead Press (Barbell)",3],
];
const by = {};
for (const [n, k] of week) { const g = recapGroupOf(getMuscle(n)); if (g) by[g] = (by[g] || 0) + k; }
const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0];
console.log("groups:", JSON.stringify(by));
ok(top === "Legs", `Muse's leg-heavy week reads Legs, got ${top}`);
ok(recapGroupOf("Quads") === "Legs" && recapGroupOf("Calves") === "Legs", "leg muscles group as Legs");
ok(recapGroupOf("Cardio") === null && recapGroupOf("Yoga") === null, "cardio/yoga never win");
ok(recapGroupOf("Chest") === "Chest" && recapGroupOf("Core") === "Core", "single-name groups unchanged");
ok(recapGroupOf(null) === null, "null muscle");
console.log(fail ? "FAIL all" : "PASS all"); process.exit(fail ? 1 : 0);
