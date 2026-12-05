// MUSE PASS 10 (Dec 5 2026).
// 1. The Add Exercise picker dropped taps during a live workout: its rows were a component
//    declared inside the render, so the workout timer's once-a-second re-render remounted every
//    row, and a press whose down and up straddled a tick landed on two different nodes (no click).
// 2. The group FEED tab shows the group's description ("About this group"), same field as Members.
import { chromium } from "playwright-core";
const PORT = process.env.PORT || "8199";
const ME = "11111111-1111-4111-8111-111111111111";
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const SESSION = { dayName: "Quick Workout", unit: "lbs", startedAt: Date.now() - 6e5,
  exercises: [{ id: "e1", name: "Barbell Bench Press", reps: "5-8", sets: [{ id: "s1", weight: "135", reps: "8", done: true, type: "normal" }] }] };
const DESC = "Monday Upper crew — chest, back, shoulders & arms. Post your workout after you lift.";
const groups = [{ id: "a1a1a1a1-0000-4000-8000-000000000001", name: "Upper Day Crew", member_ids: [ME], created_by: ME, description: DESC },
                { id: "a1a1a1a1-0000-4000-8000-000000000002", name: "Quiet Crew", member_ids: [ME], created_by: ME, description: "" }];
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
async function boot(withWorkout) {
  const page = await browser.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
  await page.addInitScript(([me, sess, w]) => {
    localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {},
      workoutDates: {}, prEvents: [], bodyLog: [], posts: [], prs: {}, groups: [], users: [{ id: me, username: "momo", name: "Mo", followers: [], following: [] }] }));
    localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
    localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
    if (w) { localStorage.setItem("seshd_active_session", JSON.stringify(sess)); localStorage.setItem("seshd_wstart", String(Date.now() - 6e5)); }
  }, [ME, SESSION, withWorkout]);
  await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
  await page.route("**/rest/v1/**", r => {
    const u = r.request().url();
    const J = b => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (r.request().method() !== "GET") return J([{}]);
    if (/\/rest\/v1\/(public_)?profiles\?/.test(u)) return J([{ id: ME, username: "momo", name: "Mo", unit: "lbs", theme: "dark", seen_onboarding: true }]);
    if (/\/rest\/v1\/groups\?/.test(u)) return J(groups);
    return J([]);
  });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2600);
  return page;
}

// ── 1. A slow tap across a timer tick still adds the exercise ───────────────────────────────
{
  const page = await boot(true);
  await page.getByText("+ Add Exercise", { exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByPlaceholder("Search exercises...").last().fill("Rowing Machine");
  await page.waitForTimeout(300);
  // Text, not the data-expick-row hook, so this same check runs against the pre-fix build.
  const row = page.getByText("Rowing Machine", { exact: true }).last();
  const ok = await row.count();
  check("[control] the picker lists Rowing Machine", ok > 0);
  if (ok) {
    const bb = await row.boundingBox();
    await page.mouse.move(bb.x + 40, bb.y + bb.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1400);           // longer than one timer tick
    await page.mouse.up();
    await page.waitForTimeout(600);
    // NOT the "Search exercises..." placeholder: the workout's own exercise rows carry the same one,
    // so that box stays visible after a successful pick. The picker's rows are what goes away.
    const closed = !(await page.getByText("Add Exercise", { exact: true }).isVisible().catch(() => false));
    const added = await page.evaluate(() => [...document.querySelectorAll("input")].some(i => i.value === "Rowing Machine"));
    check("one slow tap across a timer tick picks the exercise (sheet closes)", closed, "sheet still open — the tap was lost");
    check("...and Rowing Machine is in the workout", closed && added);
  }
  await page.close();
}

// ── 2. The group feed tab says what the group is for ────────────────────────────────────────
{
  const page = await boot(false);
  const openGroup = async (name) => {
    await page.locator('[aria-label="Discover"], [aria-label="discover"]').first().click({ force: true });
    await page.waitForTimeout(800);
    const gt = page.getByText(/^Groups$/).first();
    if (await gt.count()) { await gt.click({ force: true }); await page.waitForTimeout(500); }
    await page.getByText(new RegExp(`^${name}$`)).first().click({ force: true });
    await page.waitForTimeout(1200);
  };
  await openGroup("Upper Day Crew");
  const about = await page.locator("[data-group-about]").first().innerText().catch(() => "");
  check("the Feed tab shows an About card with the description", about.includes(DESC), JSON.stringify(about));
  check("[control] the group opened on the Feed tab", await page.getByPlaceholder("Post to Upper Day Crew...").count() > 0);
  await page.getByRole("button", { name: /^Members$/ }).first().click({ force: true }); await page.waitForTimeout(400);
  check("[control] Members still shows the same text", (await page.evaluate(() => document.body.innerText)).includes(DESC));
  await page.close();
  const p2 = await boot(false);
  await p2.locator('[aria-label="Discover"], [aria-label="discover"]').first().click({ force: true }); await p2.waitForTimeout(800);
  const gt = p2.getByText(/^Groups$/).first(); if (await gt.count()) { await gt.click({ force: true }); await p2.waitForTimeout(500); }
  await p2.getByText(/^Quiet Crew$/).first().click({ force: true }); await p2.waitForTimeout(1200);
  check("[control] the description-less group opened", await p2.getByPlaceholder("Post to Quiet Crew...").count() > 0);
  check("a group with no description shows no About card", await p2.locator("[data-group-about]").count() === 0);
  await p2.close();
}
await browser.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);
