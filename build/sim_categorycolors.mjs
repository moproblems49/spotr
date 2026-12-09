// A CATEGORY COLOUR MUST NOT BE THE THEME'S ACCENT, AND MUST STILL BE VISIBLE.
//
// The muscle-balance bars (GROUP_COLOR) and the strength levels (LEVEL_COLOR) are written once
// per light/dark, but every theme picks its own accent — and the accent means "earned" (PRs,
// progress). On Midnight the Push bar and the Novice level were that accent to within deltaE 1.5,
// and on Halloween the Exceptional level was its orange. `offAccent` now swaps a clashing entry for
// an alternate. This sweeps EVERY registered theme (ids read from THEME_META, so a new theme is
// covered automatically), reads both maps OUT of src/App.jsx rather than keeping a copy, runs them
// through the shipped `offAccent`, and asserts: nothing lands within ACCENT_CLASH_DE of the accent,
// every colour still clears 3:1 on the theme's bg and surface, and no two entries in one map
// collapse onto each other after a swap.
import { JSDOM } from "jsdom";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const BUILD = dirname(fileURLToPath(import.meta.url));
const ROOT = join(BUILD, "..");
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
global.window = dom.window; global.document = dom.window.document;
try { Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true }); } catch {}
const { offAccent, colorDeltaE, ACCENT_CLASH_DE, CATEGORY_ALTS } = await import(join(BUILD, "app.mjs"));

const src = readFileSync(join(ROOT, "src/App.jsx"), "utf8");
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const metaStart = src.indexOf("const THEME_META = [");
const ids = [...src.slice(metaStart, src.indexOf("\n];", metaStart)).matchAll(/id:\s*"(\w+)"/g)].map(m => m[1]);
const theme = id => {
  const s = src.indexOf(`  ${id}: {`); const b = src.slice(s, src.indexOf("\n  },", s)); const t = {};
  for (const m of b.matchAll(/(\w+):\s*"(#[0-9a-fA-F]{6})"/g)) t[m[1]] = m[2];
  t.isDark = /isDark:\s*true/.test(b); return t;
};
check("found the registered themes", ids.length >= 10, JSON.stringify(ids));

// Pull each map's dark and light literal straight out of the source.
function maps(name) {
  const at = src.indexOf(`const ${name} = offAccent(C.isDark`);
  if (at === -1) throw new Error(`${name} is no longer built through offAccent — this guard cannot see it`);
  const chunk = src.slice(at, at + 900);
  const objs = [...chunk.matchAll(/\{([^{}]+)\}/g)].slice(0, 2).map(m => {
    const o = {}; for (const kv of m[1].matchAll(/(?:"([^"]+)"|(\w+))\s*:\s*"(#[0-9a-fA-F]{6})"/g)) o[kv[1] || kv[2]] = kv[3]; return o;
  });
  return { dark: objs[0], light: objs[1] };
}
for (const name of ["GROUP_COLOR", "LEVEL_COLOR"]) {
  const m = maps(name);
  check(`${name}: both literals parsed`, Object.keys(m.dark).length >= 5 && Object.keys(m.light).length >= 5, JSON.stringify(m));
  for (const id of ids) {
    const t = theme(id);
    const out = offAccent(t.isDark ? m.dark : m.light, t.accent, CATEGORY_ALTS);
    const clash = Object.entries(out).filter(([, c]) => colorDeltaE(c, t.accent) < ACCENT_CLASH_DE);
    check(`${id} ${name}: nothing is the accent (${t.accent})`, !clash.length,
      clash.map(([k, c]) => `${k} ${c} dE ${colorDeltaE(c, t.accent).toFixed(1)}`).join(", "));
    const dim = Object.entries(out).filter(([, c]) => Math.min(ratio(c, t.bg), ratio(c, t.surface)) < 3);
    check(`${id} ${name}: every colour clears 3:1 on bg and surface`, !dim.length,
      dim.map(([k, c]) => `${k} ${c} ${Math.min(ratio(c, t.bg), ratio(c, t.surface)).toFixed(2)}`).join(", "));
    const vals = Object.entries(out); const twins = [];
    for (let i = 0; i < vals.length; i++) for (let j = i + 1; j < vals.length; j++)
      if (colorDeltaE(vals[i][1], vals[j][1]) < 8) twins.push(`${vals[i][0]}~${vals[j][0]}`);
    check(`${id} ${name}: no two entries look the same`, !twins.length, twins.join(", "));
  }
}
console.log(fails ? `FAIL all (${fails})` : "PASS all");
process.exit(fails ? 1 : 0);
