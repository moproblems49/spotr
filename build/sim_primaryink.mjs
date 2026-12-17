// A GLYPH INSIDE A C.primary FILL MUST TAKE C.onPrimary, NEVER A HARDCODED WHITE (Mo, Dec 17).
//
// C.primary is near-black on the light themes and near-WHITE on the dark ones, so a hardcoded
// "#fff" tick or icon inside it is invisible on every dark theme. Mo found two from his phone on
// Halloween: the insight card's trending-up icon and the share-to-groups checkbox tick. A sweep
// then found two more, the Discover member-picker tick and the big tick on onboarding's closing
// screen (seen by every new signup on a dark theme). sim_accentbutton only polices C.accent fills,
// which is how all four got through.
//
// Shape checked: a line that sets `background … C.primary`, followed within the next 5 lines by a
// `stroke`/`color`/`fill` of "#fff"/"#ffffff"/"white". Comment lines are skipped. A ternary whose
// white is the DISABLED branch (on C.border) is allowed only when the same line pairs it with
// C.onPrimary for the C.primary branch.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, jsxFiles } from "./source_files.mjs";

let fails = 0, scanned = 0, fills = 0;
const WHITE = /(stroke|color|fill)\s*[=:]\s*\{?\s*"(#fff|#ffffff|white)"/i;
for (const rel of jsxFiles()) {
  // Blank out every /* ... */ block (JSX comments included) and // line comments, keeping line
  // numbers, so prose ABOUT the bug cannot be read as the bug.
  const src = readFileSync(join(ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
  const lines = src.split("\n");
  scanned++;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!/background/.test(l) || !/C\.primary/.test(l) || /^\s*(\/\/|\*|\{\/\*)/.test(l)) continue;
    fills++;
    for (let j = i; j <= i + 5 && j < lines.length; j++) {
      const m = lines[j];
      if (/^\s*(\/\/|\*|\{\/\*)/.test(m)) continue;
      if (!WHITE.test(m)) continue;
      if (/C\.onPrimary/.test(m) && /C\.border|C\.divider/.test(m)) continue; // disabled-branch ternary
      fails++;
      console.log(`FAIL ${rel}:${j + 1} white glyph inside a C.primary fill — ${m.trim().slice(0, 140)}`);
    }
  }
}
if (scanned < 5) { fails++; console.log(`FAIL scanned only ${scanned} files`); }
if (fills < 20) { fails++; console.log(`FAIL [control] found only ${fills} C.primary fills — the scan is not seeing the code`); }
else console.log(`PASS [control] scanned ${scanned} files, ${fills} C.primary fills`);
console.log(fails ? `FAIL all (${fails})` : "PASS all");
process.exit(fails ? 1 : 0);
