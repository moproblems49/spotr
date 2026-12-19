// A FINISHED SET MUST LOOK FINISHED ON EVERY THEME (Mo, Dec 18: on Quadball the done rows blended
// into the undone ones). The done tint used to be a 5.5% green wash, ~1.1:1 in brightness, which
// only read on themes where the green HUE stood out — Quadball's canvas is already green. doneTint()
// derives the tint from each palette's own surface + green so it clears a luminance floor. This
// sweeps EVERY registered theme, so a future theme cannot ship with invisible done rows.
const _ls = new Map();
globalThis.localStorage = { getItem: k => (_ls.has(k) ? _ls.get(k) : null), setItem: (k, v) => _ls.set(k, String(v)), removeItem: k => _ls.delete(k) };
globalThis.window = undefined;
const { doneTint, THEMES, setTypeColors } = await import("./app.mjs");
const SET_TYPE_SAMPLE = C => ["warmup", "drop", "failure", "normal"].map(ty => { const c = setTypeColors(ty, C); return [ty, c.stripe, c.ink]; });
let fails = 0;
const check = (l, c, d) => { if (c) console.log(`PASS ${l}`); else { fails++; console.log(`FAIL ${l}${d ? " — " + d : ""}`); } };
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const ids = Object.keys(THEMES || {});
check("[control] themes are registered", ids.length >= 9, `${ids.length}`);
for (const id of ids) {
  const C = THEMES[id];
  const t = doneTint(C);
  const rb = ratio(t.bg, C.surface), rr = ratio(t.border, C.surface);
  check(`${id}: done row stands off an undone row (>=1.25:1)`, rb >= 1.25, `${rb.toFixed(2)}:1 (${t.bg} vs ${C.surface})`);
  check(`${id}: done border stands off the surface (>=1.8:1)`, rr >= 1.8, `${rr.toFixed(2)}:1`);
  // The row's grey labels sit ON the tint, so they must still be readable there.
  check(`${id}: grey labels stay readable on the done row (>=4.5:1)`, ratio(t.sub, t.bg) >= 4.5 && ratio(t.muted, t.bg) >= 4.5,
    `sub ${ratio(t.sub, t.bg).toFixed(2)} muted ${ratio(t.muted, t.bg).toFixed(2)}`);
  // Chips on a done row paint their ink on their OWN fill (stripe at 0x18 over the tint). The PR
  // gold and the W/D/F set-type inks must clear 4.5:1 there, not just on the bare tint.
  const mix = (a, b, t) => "#" + [1, 3, 5].map(i => { const x = parseInt(a.slice(i, i + 2), 16), y = parseInt(b.slice(i, i + 2), 16); return Math.round(x + (y - x) * t).toString(16).padStart(2, "0"); }).join("");
  const fill = st => mix(t.bg, st, 0x18 / 255);
  const pr = t.chip(C.gold);
  check(`${id}: the done-row PR chip clears 4.5:1 on its own fill`, ratio(pr, fill(C.gold)) >= 4.5, `${ratio(pr, fill(C.gold)).toFixed(2)}:1`);
  for (const [ty, st, ink] of SET_TYPE_SAMPLE(C)) {
    const v = t.chip(ink, st);
    check(`${id}: the done-row ${ty} chip clears 4.5:1 on its own fill`, ratio(v, fill(st)) >= 4.5, `${ratio(v, fill(st)).toFixed(2)}:1`);
  }
  // The tint must still lean GREEN, not just be any lighter/darker colour.
  const g = parseInt(t.bg.slice(3, 5), 16), s = parseInt(C.surface.slice(3, 5), 16);
  check(`${id}: the tint moves toward the theme's green`, C.isDark ? g > s : g !== s, `${t.bg}`);
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
