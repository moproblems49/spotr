// THE WORKOUT'S LAST SET OPENS THE REST TIMER MINIMIZED (Mo, Dec 6): the full-screen timer
// covered Finish at the moment Finish is the next thing to tap. Earlier sets keep the full timer.
import { chromium } from "playwright-core";
const ME = "11111111-1111-4111-8111-111111111111";
const S = (done) => ({ id: "s" + Math.random(), weight: "135", reps: "8", done, type: "normal" });
const SESSION = { dayName: "Push", unit: "lbs", startedAt: Date.now() - 6e5, exercises: [
  { id: "e1", name: "Barbell Bench Press", reps: "5-8", sets: [S(true), S(false)] },
  { id: "e2", name: "Dumbbell Fly", reps: "10-12", sets: [S(false)] }] };
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 402, height: 874 } });
page.setDefaultTimeout(5000);
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
await page.addInitScript(([me, sess]) => {
  if (sessionStorage.getItem("s")) return; sessionStorage.setItem("s", "1");
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], posts: [], prs: {}, groups: [], users: [] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
  localStorage.setItem("seshd_active_session", JSON.stringify(sess)); localStorage.setItem("seshd_wstart", String(Date.now() - 6e5));
}, [ME, SESSION]);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
await page.route("**/rest/v1/**", r => r.fulfill({ status: 200, contentType: "application/json",
  body: /profiles\?/.test(r.request().url()) ? JSON.stringify([{ id: ME, username: "momo", theme: "dark", seen_onboarding: true }]) : "[]" }));
await page.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2600);
const unticked = () => page.locator('[role="checkbox"][aria-checked="false"]');
const fullTimer = () => page.getByRole("button", { name: "Minimize" }).count();
const miniBar = () => page.getByLabel("Expand rest timer").count();
check("[control] two sets left to tick", (await unticked().count()) === 2, String(await unticked().count()));
// A set that is NOT the last: the full-screen timer, as before.
await unticked().first().click({ force: true }); await page.waitForTimeout(600);
check("[control] a mid-workout set opens the full-screen timer", (await fullTimer()) === 1 && (await miniBar()) === 0);
await page.evaluate(() => [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Minimize")?.click()); await page.waitForTimeout(400);
check("[control] minimizing it leaves only the bar", (await fullTimer()) === 0 && (await miniBar()) === 1, `full=${await fullTimer()} mini=${await miniBar()}`);
// Wait out the minimized bar's own state so the next open is a fresh setRest, not a leftover.
// The last set: minimized, and Finish is tappable.
await page.evaluate(() => document.querySelector('[role="checkbox"][aria-checked="false"]')?.click()); await page.waitForTimeout(600);
check("[control] every set is now ticked", (await unticked().count()) === 0, String(await unticked().count()));
check("the workout's last set opens the timer minimized", (await fullTimer()) === 0 && (await miniBar()) === 1, `full=${await fullTimer()} mini=${await miniBar()}`);
const fin = await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find(x => /^finish$/i.test((x.textContent || "").trim()));
  if (!btn) return "no finish";
  const r = btn.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return btn.contains(hit) ? "ok" : "covered by " + (hit?.outerHTML || "").slice(0, 60);
});
check("and Finish is tappable, not covered", fin === "ok", fin);
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);
