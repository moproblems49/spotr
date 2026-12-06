// SUGGESTED PEOPLE: 5 to start, "See more" adds 10 at a time, gone once everyone is listed (Mo, Dec 6).
import { chromium } from "playwright-core";
const ME = "11111111-1111-4111-8111-111111111111";
const others = Array.from({ length: 12 }, (_, i) => ({ id: `22222222-2222-4222-8222-0000000000${String(i).padStart(2, "0")}`, username: `lifter${i}`, name: `Lifter ${i}`, is_public: true }));
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome", args: ["--no-sandbox"] });
const page = await b.newPage({ viewport: { width: 402, height: 874 } });
page.setDefaultTimeout(5000);
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
page.on("pageerror", e => { fails++; console.log("PAGEERROR:", e.message.slice(0, 160)); });
await page.addInitScript(me => {
  localStorage.setItem("seshd_v1", JSON.stringify({ currentUserId: me, theme: "dark", unit: "lbs", programs: [], history: {}, workoutDates: {}, prEvents: [], bodyLog: [], posts: [], prs: {}, groups: [], users: [] }));
  localStorage.setItem("seshd_session", JSON.stringify({ access_token: "t", user: { id: me } }));
  localStorage.setItem("seshd_onboarded", "1"); localStorage.setItem("seshd_custom_merge_v1", "1");
}, ME);
await page.route("**/auth/v1/**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "t", user: { id: ME } }) }));
await page.route("**/rest/v1/**", r => {
  const u = r.request().url();
  const J = x => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(x) });
  if (r.request().method() !== "GET") return J([{}]);
  if (/\/rest\/v1\/(public_)?profiles\?/.test(u)) return J([{ id: ME, username: "momo", name: "Mo", theme: "dark", seen_onboarding: true }, ...others]);
  return J([]);
});
await page.goto("http://127.0.0.1:8199/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2600);
await page.locator('[aria-label="Discover"], [aria-label="discover"]').first().click({ force: true });
await page.waitForTimeout(1500);
const count = () => page.evaluate(() => document.querySelectorAll("[data-follow-btn]").length);
const more = () => page.locator("[data-suggest-more]");
check("[control] Suggested people renders", await page.getByText("Suggested people").count() > 0);
check("starts with 5 people", (await count()) === 5, String(await count()));
check("a See more button offers the other 7", (await more().count()) === 1 && /See more \(7\)/.test(await more().innerText()), await more().innerText().catch(() => "none"));
if (await more().count()) { await more().click(); await page.waitForTimeout(300); }
check("tapping it shows everyone (5 + up to 10)", (await count()) === 12, String(await count()));
check("and the button is gone when nobody is left", (await more().count()) === 0);
await b.close();
console.log(fails ? `FAIL ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);
