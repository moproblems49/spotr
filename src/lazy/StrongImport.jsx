import { useState, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  F, MONO, RADIUS, sb, toast, markSettingsEdit, EdgeSwipeBack, KB_SAFE_INSET,
  ExercisePickerSheet, SectionLabel, Switch, confirmAction,
} from "../App.jsx";
import { devError, cvt } from "../engine/core.js";
import { epley1RM, historyMaxPRs } from "../engine/workout.js";
import { getMuscle } from "../engine/exercises.js";
import { parseWorkoutExport, resolveImportNames, strongToSessions, isImportedSessionId } from "../engine/strongimport.js";

// ── IMPORT FROM STRONG ──────────────────────────────────────────────────────────────────────────
// The single biggest reason someone with years of Strong history will not switch: their PRs and
// charts ARE the value, and starting from zero throws them away. This screen turns a Strong CSV
// export into ordinary Seshd sessions.
//
// THE ONE RULE: NOTHING IS WRITTEN UNTIL EVERY EXERCISE HAS AN ANSWER. An exercise name Seshd
// cannot resolve still imports and still shows in History, while `getMuscle` returns nothing --
// so the muscle map, weekly volume, readiness and "most trained" silently get zero from it. That
// is the demo-corpus scar in CLAUDE.md at the scale of a whole training history. So an unmatched
// name must be pointed at a library exercise, a custom exercise, or explicitly skipped.
//
// Lazy-loaded: a person runs this once, ever.

const SKIP = "\u0000skip";
const BATCH = 50;

export default function StrongImport({ C, store, setStore, token, currentUserId, unit: defaultUnit, onBack, onDone, onRequestApp }) {
  const fileRef = useRef(null);
  const [stage, setStage] = useState("pick"); // pick | review | importing | done
  const [err, setErr] = useState("");
  const [parsed, setParsed] = useState(null); // { workouts, skippedSets }
  const [auto, setAuto] = useState({});       // raw -> { name, how, exact }
  const [chosen, setChosen] = useState({});   // raw -> library name | SKIP (user answers + overrides)
  const [unit, setUnit] = useState(defaultUnit || "lbs");
  const [picking, setPicking] = useState(null); // raw name currently being mapped
  const [showMatched, setShowMatched] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [skipOverlap, setSkipOverlap] = useState(true);
  const [removing, setRemoving] = useState(false);

  // Everything an earlier import put in History. The id itself says so (see isImportedSessionId),
  // so no separate record of "what was imported" can drift out of step with the data.
  const imported = useMemo(() => {
    const out = [];
    Object.entries(store.history || {}).forEach(([date, day]) =>
      Object.entries(day || {}).forEach(([sid, sess]) => { if (isImportedSessionId(sid)) out.push({ date, sid, sess }); }));
    return out;
  }, [store.history]);

  // Sets per raw exercise name, so the list can lead with what matters most.
  const setCounts = useMemo(() => {
    const m = {};
    (parsed?.workouts || []).forEach(w => w.exercises.forEach(e => { m[e.rawName] = (m[e.rawName] || 0) + e.sets.length; }));
    return m;
  }, [parsed]);
  const rawNames = useMemo(() => Object.keys(setCounts).sort((a, b) => setCounts[b] - setCounts[a]), [setCounts]);
  const answerFor = (raw) => chosen[raw] ?? auto[raw]?.name ?? null;
  const unanswered = rawNames.filter(r => !answerFor(r));
  const matchedAuto = rawNames.filter(r => auto[r] && chosen[r] === undefined);

  const range = useMemo(() => {
    const ds = (parsed?.workouts || []).map(w => w.date.slice(0, 10)).sort();
    return ds.length ? [ds[0], ds[ds.length - 1]] : null;
  }, [parsed]);
  const totalSets = rawNames.reduce((a, r) => a + setCounts[r], 0);
  // The button's count must be what will actually be WRITTEN. A workout made up only of skipped
  // exercises has nothing left to import -- measured on a real export, the label read 328 while
  // 327 landed. A label is a claim about a number.
  // The id each Strong workout WILL have, aligned with parsed.workouts. Ids are deterministic, so
  // this answers two different questions below without a second conversion.
  const importIds = useMemo(() => {
    if (!parsed) return [];
    const nameMap = Object.fromEntries(rawNames.map(r => [r, "x"]));
    try { return strongToSessions(parsed.workouts, { userId: currentUserId, unit, nameMap }).map(s => s.id); }
    catch { return []; }
  }, [parsed, currentUserId, unit, rawNames]);

  // (1) Already imported (a re-run): upserts onto the same rows rather than duplicating -- worth
  // SAYING, or a second run looks scary.
  // (2) OVERLAP: a Strong workout on a day that already holds a session logged IN SESHD. Those ids
  // can never match (a native session's id is random), so without this a person who ran both apps
  // side by side imports every shared day twice and doubles volume, streak and training load. It
  // is keyed on the DAY because that is all the two apps share; an ordinary second session on the
  // same day is possible, which is why this is a choice (default: skip) rather than a rule.
  const { alreadyIn, overlapIdx } = useMemo(() => {
    const hist = store.history || {};
    const mine = new Set(importIds);
    let already = 0; const overlap = new Set();
    (parsed?.workouts || []).forEach((w, i) => {
      const day = hist[w.date.slice(0, 10)] || {};
      const ids = Object.keys(day);
      if (ids.includes(importIds[i])) already++;
      else if (ids.some(id => !mine.has(id))) overlap.add(i);
    });
    return { alreadyIn: already, overlapIdx: overlap };
  }, [parsed, store.history, importIds]);
  const excluded = (i) => skipOverlap && overlapIdx.has(i);
  const importCount = (parsed?.workouts || []).filter((w, i) => !excluded(i) && w.exercises.some(e => answerFor(e.rawName) !== SKIP)).length;

  const onFile = async (file) => {
    setErr("");
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseWorkoutExport(text);
      if (!res.workouts.length) throw new Error("No workouts found in that file.");
      const names = [...new Set(res.workouts.flatMap(w => w.exercises.map(e => e.rawName)))];
      setAuto(resolveImportNames(names).matched);
      setChosen({});
      // Hevy names its unit in the header, so there is nothing to ask; Strong does not.
      if (res.unit) setUnit(res.unit);
      setParsed(res);
      setStage("review");
    } catch (e) {
      setErr(e?.message || "Couldn't read that file.");
    }
  };

  const runImport = async () => {
    if (unanswered.length || !parsed || !importCount) return;
    const nameMap = {};
    rawNames.forEach(r => { const a = answerFor(r); if (a && a !== SKIP) nameMap[r] = a; });
    // Skipped exercises are removed BEFORE conversion, and a workout left with nothing is dropped.
    const workouts = parsed.workouts
      .filter((w, i) => !excluded(i))
      .map(w => ({ ...w, exercises: w.exercises.filter(e => nameMap[e.rawName]) }))
      .filter(w => w.exercises.length);
    const sessions = strongToSessions(workouts, { userId: currentUserId, unit, nameMap });
    const rows = sessions.map(s => ({
      id: s.id, user_id: currentUserId, day_name: s.dayName, exercises: s.exercises,
      duration_secs: s.duration || 0, unit: s.unit, note: "",
      workout_date: s.date, created_at: new Date(s.finishedAt).toISOString(),
    }));
    setStage("importing");
    setProgress({ done: 0, total: rows.length, failed: 0 });

    // History rows, in batches. `on_conflict=id` + merge-duplicates makes each batch an UPSERT, so
    // a retry (or a whole second import of the same file) rewrites the same rows instead of
    // adding copies. A failed batch is counted and REPORTED -- never toasted as success.
    let done = 0, failed = 0;
    const okIds = new Set();
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      const send = () => sb.query("workout_history?on_conflict=id", {
        method: "POST", headers_extra: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(chunk),
      }, token);
      let ok = false;
      try { await send(); ok = true; }
      catch (e) {
        try { await send(); ok = true; } // one retry: the dominant failure is transient
        catch (e2) { failed += chunk.length; devError("strong import batch:", e2); }
      }
      if (ok) chunk.forEach(r => okIds.add(r.id));
      done += chunk.length;
      setProgress({ done, total: rows.length, failed });
    }
    // Only what the server CONFIRMED goes any further. A session whose batch failed is left out of
    // the local store and the notes, so nothing on screen claims a workout the server doesn't hold.
    const saved = sessions.filter(s => okIds.has(s.id));

    // Notes go to the PRIVATE profiles.workout_notes map -- never into the exercises jsonb, which
    // followers and a public profile can read. Awaited BEFORE the refresh below, because
    // loadUserData REPLACES workoutNotes from the server: refreshing first would wipe these.
    const importedNotes = {};
    saved.forEach(s => { if (Object.keys(s.notes).length) importedNotes[s.id] = s.notes; });
    let notesFailed = false;
    if (Object.keys(importedNotes).length) {
      const merged = { ...(store.workoutNotes || {}), ...importedNotes };
      markSettingsEdit();
      setStore(p => ({ ...p, workoutNotes: { ...(p.workoutNotes || {}), ...importedNotes } }));
      try {
        await sb.query(`profiles?id=eq.${currentUserId}`, { method: "PATCH", body: JSON.stringify({ workout_notes: merged }) }, token);
      } catch (e) { notesFailed = true; devError("strong import notes:", e); }
    }

    // Show them immediately; the refresh then re-reads the server (which rebuilds PRs from history).
    setStore(p => {
      const h = { ...(p.history || {}) };
      saved.forEach(s => {
        h[s.date] = { ...(h[s.date] || {}), [s.id]: {
          dayName: s.dayName, exercises: s.exercises, duration: s.duration, unit: s.unit, note: "", finishedAt: s.finishedAt,
        } };
      });
      return { ...p, history: h };
    });
    setProgress({ done: rows.length, total: rows.length, failed });
    setStage("done");
    try { await onDone?.(); } catch (e) { devError("strong import refresh:", e); }
    if (failed) toast(`${rows.length - failed} of ${rows.length} imported — run it again to finish`);
    else if (notesFailed) toast("Workouts imported — notes didn't save, run it again");
    else toast(`Imported ${rows.length} workout${rows.length === 1 ? "" : "s"}`);
  };

  // ── UNDO IMPORT ─────────────────────────────────────────────────────────────────────────────
  // The thing that makes trying an import feel safe. Deleting the rows is the easy half; the PRs
  // are the half that bites. Nothing else in the app ever LOWERS a PR on its own: loadUserData
  // takes the MAX of the server's personal_records, history, and the in-memory store. So an undo
  // that only deleted history would leave every imported best standing forever. Order matters:
  //   1. work out, from local history alone, what every affected PR falls to without the imports;
  //   2. write those PRs FIRST and stop, changing nothing, if any write fails. loadUserData
  //      max-merges the server row over local, so a PR write that lands after the refresh (or
  //      never) puts the imported best straight back -- the t-bar scar. The reverse order fails
  //      safe: a lowered PR with some imported rows still on the server is healed upward by the
  //      next refresh, which rebuilds PRs from history;
  //   3. delete the rows, counting what the server CONFIRMED (return=representation);
  //   4. drop their private notes and PR events, then refresh.
  const removeImported = async () => {
    if (removing || !imported.length) return;
    setRemoving(true);
    const ids = imported.map(x => x.sid);
    const idSet = new Set(ids);

    const remaining = {};
    Object.entries(store.history || {}).forEach(([date, day]) => {
      const kept = Object.fromEntries(Object.entries(day || {}).filter(([sid]) => !idSet.has(sid)));
      if (Object.keys(kept).length) remaining[date] = kept;
    });
    const names = [...new Set(imported.flatMap(x => (x.sess?.exercises || []).map(e => e?.name).filter(Boolean)))];
    const maxW = historyMaxPRs(remaining, names);
    const e1 = {}, vol = {};
    names.forEach(n => { e1[n] = 0; vol[n] = 0; });
    Object.values(remaining).forEach(day => Object.values(day).forEach(w => {
      const wu = w?.unit || "lbs";
      (w?.exercises || []).forEach(ex => {
        if (!(ex?.name in e1)) return;
        (ex.sets || []).forEach(st => {
          const done = st?.done === true || (st?.done === undefined && parseFloat(st?.reps) > 0);
          if (!done || st?.type === "warmup") return;
          const wt = parseFloat(st.weight), r = parseInt(st.reps);
          if (!wt || wt <= 0 || !r || r < 1) return;
          const lbs = wu === "lbs" ? wt : cvt(wt, "kg", "lbs");
          e1[ex.name] = Math.max(e1[ex.name], Math.round(epley1RM(lbs, r, 12)));
          vol[ex.name] = Math.max(vol[ex.name], lbs * r);
        });
      });
    }));

    const prWrites = names.map(n => maxW[n] > 0
      ? [`personal_records?on_conflict=user_id,exercise_name`, { method: "POST", headers_extra: { Prefer: "resolution=merge-duplicates" },
          body: JSON.stringify({ user_id: currentUserId, exercise_name: n, weight_lbs: maxW[n] }) }]
      : [`personal_records?user_id=eq.${currentUserId}&exercise_name=eq.${encodeURIComponent(n)}`, { method: "DELETE" }]);
    const once = async ([url, opts]) => {
      try { await sb.query(url, opts, token); return true; }
      catch (e) { try { await sb.query(url, opts, token); return true; } catch (e2) { devError("undo import PR:", e2); return false; } }
    };
    const prOk = await Promise.all(prWrites.map(once));
    if (prOk.includes(false)) {
      setRemoving(false);
      toast("Couldn't remove imported workouts — check your connection and try again");
      return;
    }

    const gone = new Set();
    for (let i = 0; i < ids.length; i += 40) {
      const chunk = ids.slice(i, i + 40);
      const del = () => sb.query(`workout_history?user_id=eq.${currentUserId}&id=in.(${chunk.join(",")})`, { method: "DELETE" }, token);
      let rows = null;
      try { rows = await del(); } catch (e) { try { rows = await del(); } catch (e2) { devError("undo import batch:", e2); } }
      // A DELETE that RLS filters changes 0 rows and raises nothing, so only a returned row counts.
      if (Array.isArray(rows)) rows.forEach(r => r?.id && gone.add(r.id));
    }
    // Counted from what came back, not from which requests threw: a chunk that returns fewer rows
    // than it sent is a partial removal too.
    const failed = ids.length - gone.size;

    const notes = Object.fromEntries(Object.entries(store.workoutNotes || {}).filter(([sid]) => !gone.has(sid)));
    const notesChanged = Object.keys(notes).length !== Object.keys(store.workoutNotes || {}).length;
    const prEvents = (store.prEvents || []).filter(e => !gone.has(e.sid));
    const eventsChanged = prEvents.length !== (store.prEvents || []).length;

    setStore(p => {
      // Filter the CURRENT history rather than writing a click-time snapshot over it, so a session
      // that landed while this ran is not dropped.
      const h = {};
      Object.entries(p.history || {}).forEach(([date, day]) => {
        const kept = Object.fromEntries(Object.entries(day || {}).filter(([sid]) => !gone.has(sid)));
        if (Object.keys(kept).length) h[date] = kept;
      });
      const dates = { ...(p.workoutDates || {}) };
      Object.keys(dates).forEach(d => { if (!h[d]) delete dates[d]; });
      const prs = { ...(p.prs || {}) }, prsE1rm = { ...(p.prsE1rm || {}) }, prsVolume = { ...(p.prsVolume || {}) };
      names.forEach(n => {
        if (maxW[n] > 0) { prs[n] = maxW[n]; prsE1rm[n] = e1[n]; prsVolume[n] = vol[n]; }
        else { delete prs[n]; delete prsE1rm[n]; delete prsVolume[n]; }
      });
      return { ...p, history: h, workoutDates: dates, prs, prsE1rm, prsVolume,
        prEvents: (p.prEvents || []).filter(e => !gone.has(e.sid)),
        workoutNotes: notesChanged ? Object.fromEntries(Object.entries(p.workoutNotes || {}).filter(([sid]) => !gone.has(sid))) : p.workoutNotes };
    });

    const patch = {};
    if (notesChanged) patch.workout_notes = notes;
    if (eventsChanged) patch.pr_events = prEvents;
    if (Object.keys(patch).length) {
      if (notesChanged) markSettingsEdit();
      // A PATCH is replayable, so the durable queue genuinely holds it if the network drops here.
      try { await sb.queueWrite(`profiles?id=eq.${currentUserId}`, { method: "PATCH", body: JSON.stringify(patch) }, token); }
      catch (e) { devError("undo import profile patch:", e); }
    }

    try { await onDone?.(); } catch (e) { devError("undo import refresh:", e); }
    setRemoving(false);
    toast(!gone.size
      ? "Couldn't remove imported workouts — check your connection and try again"
      : failed
        ? `Removed ${gone.size} of ${ids.length} — run it again to finish`
        : `Removed ${gone.size} imported workout${gone.size === 1 ? "" : "s"}`);
  };

  const askRemoveImported = () => confirmAction({
    title: "Remove imported workouts?",
    message: `This deletes the ${imported.length} workout${imported.length === 1 ? "" : "s"} you imported, and any PRs they set. Workouts you logged in Seshd stay. You can import the file again later.`,
    confirmLabel: "Remove", destructive: true, onConfirm: removeImported,
  });

  // A plain function, not <Row/>: a component declared inside the render is a new type every
  // render, so each re-render remounts every row and can drop a tap that straddles it (Dec 6).
  const row = (key, { raw, answer, how, onTap }) => {
    const muscle = answer && answer !== SKIP ? getMuscle(answer) : null;
    return (
      <div key={key} data-import-row={raw} style={{ display: "flex", alignItems: "center", gap: 4, borderTop: `1px solid ${C.divider}` }}>
      <button onClick={onTap} style={{
        flex: 1, minWidth: 0, textAlign: "left", background: "none", border: "none",
        padding: "11px 2px", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontFamily: F,
      }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, color: C.text, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{raw}</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {!answer ? "Choose an exercise" : answer === SKIP ? "Skipped — won't be imported" : `→ ${answer}${muscle ? ` · ${muscle}` : ""}${how ? " (best guess)" : ""}`}
          </div>
        </div>
        <span style={{ fontSize: 11, color: C.sub, fontFamily: MONO, flexShrink: 0 }}>{setCounts[raw]} set{setCounts[raw] === 1 ? "" : "s"}</span>
        <span style={{ fontSize: 14, color: C.sub, flexShrink: 0 }}>›</span>
      </button>
      {answer !== SKIP && (
        <button onClick={() => setChosen(c => ({ ...c, [raw]: SKIP }))} aria-label={`Skip ${raw}`} style={{
          background: "none", border: "none", padding: "11px 6px 11px 8px", cursor: "pointer", fontFamily: F,
          fontSize: 12, fontWeight: 600, color: C.sub, flexShrink: 0,
        }}>Skip</button>
      )}
      </div>
    );
  };

  const primaryBtn = (disabled) => ({
    width: "100%", padding: "14px", borderRadius: RADIUS.md, border: "none", fontFamily: F,
    fontSize: 15, fontWeight: 700, cursor: disabled ? "default" : "pointer",
    background: disabled ? C.divider : C.primary, color: disabled ? C.sub : C.onPrimary,
  });

  return createPortal(
    <EdgeSwipeBack onBack={stage === "importing" ? () => {} : onBack} style={{
      position: "fixed", ...KB_SAFE_INSET, background: C.bg, zIndex: 62,
      display: "flex", flexDirection: "column", overflow: "hidden",
    }}>
      <div data-no-tab-swipe data-fullscreen-overlay="true" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: F }}>
        <div style={{
          display: "flex", alignItems: "center", gap: 6, flexShrink: 0,
          padding: "calc(env(safe-area-inset-top) + 10px) 14px 10px", borderBottom: `1px solid ${C.divider}`,
        }}>
          <button onClick={onBack} disabled={stage === "importing"} aria-label="Back" className="seshd-hit" style={{
            fontSize: 20, color: C.text, background: "none", border: "none", cursor: "pointer", padding: "12px 14px 12px 6px",
            opacity: stage === "importing" ? 0.3 : 1,
          }}>‹</button>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>Import workouts</div>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "16px 16px 40px", display: "flex", flexDirection: "column", gap: 14 }}>
          {stage === "pick" && (
            <>
              <div style={{ fontSize: 14, color: C.text, lineHeight: 1.5 }}>
                Bring your training history from another app — workouts, sets, warm-ups and notes. Your PRs and charts rebuild from it.
              </div>
              {/* Only the apps the parser actually reads are marked SUPPORTED; everything else is said
                  plainly, so an unsupported file is never refused as a surprise. Add a row when a
                  third format lands, built against a REAL export like these two were. */}
              <div data-import-sources style={{ border: `1px solid ${C.border}`, borderRadius: 12, overflow: "hidden" }}>
                {[
                  ["Strong", ["Open Strong and go to Settings", "Tap Export Strong Data and save the CSV"]],
                  ["Hevy", ["Open Hevy and go to Settings", "Tap Export & Import Data, then Export Workouts"]],
                ].map(([app, steps]) => (
                  <div key={app} data-import-source={app} style={{ padding: "12px 14px", borderBottom: `1px solid ${C.divider}` }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <div style={{ fontSize: 14, color: C.text, fontWeight: 600 }}>{app}</div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: C.green, letterSpacing: 0.5 }}>SUPPORTED</div>
                    </div>
                    <ol data-import-steps style={{ fontSize: 12, color: C.sub, lineHeight: 1.6, margin: "6px 0 0", paddingLeft: 18 }}>
                      {steps.map(t => <li key={t}>{t}</li>)}
                      <li>Come back here and tap <b style={{ color: C.text }}>Choose export file</b></li>
                    </ol>
                  </div>
                ))}
                <div style={{ padding: "12px 14px" }}>
                  <div style={{ fontSize: 14, color: C.text, fontWeight: 600 }}>Other apps</div>
                  <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.5, marginTop: 4 }}>
                    Fitbod and others aren't supported yet. Tell us which one you use and we'll prioritise it.
                  </div>
                  {onRequestApp && (
                    <button data-import-request onClick={onRequestApp} style={{
                      marginTop: 8, padding: 0, background: "none", border: "none", cursor: "pointer",
                      fontSize: 13, fontWeight: 600, color: C.accentInk, fontFamily: "inherit", textAlign: "left",
                    }}>Request an app</button>
                  )}
                </div>
              </div>
              <input ref={fileRef} type="file" accept=".csv,text/csv,text/comma-separated-values"
                onChange={e => { onFile(e.target.files?.[0]); e.target.value = ""; }}
                style={{ display: "none" }} data-strong-file/>
              <button onClick={() => fileRef.current?.click()} style={primaryBtn(false)}>Choose export file</button>
              {err && <div role="alert" style={{ fontSize: 13, color: C.red, lineHeight: 1.45 }}>{err}</div>}
              <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.5 }}>
                Safe to run more than once — importing the same file again updates those workouts instead of adding copies. You can remove an import later.
              </div>
              {imported.length > 0 && (
                <div data-import-undo style={{ borderTop: `1px solid ${C.divider}`, paddingTop: 14, marginTop: 4 }}>
                  <SectionLabel C={C}>Imported history</SectionLabel>
                  <div style={{ fontSize: 13, color: C.text, margin: "6px 0 8px", lineHeight: 1.45 }}>
                    {imported.length} workout{imported.length === 1 ? "" : "s"} in your history came from an import.
                  </div>
                  <button data-import-remove onClick={askRemoveImported} disabled={removing} style={{
                    padding: 0, background: "none", border: "none", cursor: removing ? "default" : "pointer", textAlign: "left",
                    fontSize: 13, fontWeight: 600, color: C.red, fontFamily: F, opacity: removing ? 0.5 : 1,
                  }}>{removing ? "Removing…" : "Remove imported workouts"}</button>
                </div>
              )}
            </>
          )}

          {stage === "review" && parsed && (
            <>
              <div>
                <div style={{ fontSize: 22, fontWeight: 800, color: C.text, fontFamily: MONO }}>{parsed.workouts.length} workouts</div>
                <div style={{ fontSize: 13, color: C.sub, marginTop: 2 }}>
                  {totalSets.toLocaleString()} sets · {rawNames.length} exercises{range ? ` · ${range[0].slice(0, 4)}–${range[1].slice(0, 4)}` : ""}
                </div>
                {alreadyIn > 0 && (
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 6 }}>
                    {alreadyIn} of these are already in Seshd and will be updated, not duplicated.
                  </div>
                )}
                {parsed.skippedTimed > 0 && (
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 6, lineHeight: 1.45 }} data-import-timed>
                    {parsed.skippedTimed} timed or cardio set{parsed.skippedTimed === 1 ? "" : "s"} won't come across — Seshd logs weight × reps, not distance or long timers.
                  </div>
                )}
              </div>

              {overlapIdx.size > 0 && (
                <div data-import-overlap>
                  <SectionLabel C={C}>{overlapIdx.size} on days you already logged</SectionLabel>
                  <div style={{ fontSize: 12, color: C.sub, margin: "6px 0 8px", lineHeight: 1.45 }}>
                    {overlapIdx.size === 1 ? "This imported workout falls" : "These imported workouts fall"} on a day that already has a workout in Seshd. If you logged the same session in both apps, importing it counts it twice.
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>Skip {overlapIdx.size === 1 ? "it" : "them"}</span>
                    <Switch C={C} checked={skipOverlap} onChange={setSkipOverlap} label="Skip workouts on days already logged in Seshd"/>
                  </div>
                </div>
              )}

              {parsed.unit ? (
                <div data-import-unit style={{ fontSize: 13, color: C.sub }}>
                  Weights are in <b style={{ color: C.text }}>{parsed.unit}</b>, read from the file.
                </div>
              ) : (
              <div>
                  <SectionLabel C={C}>Weights are in</SectionLabel>
                  <div role="radiogroup" aria-label="Weight unit" style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    {["lbs", "kg"].map(u => (
                      <button key={u} role="radio" aria-checked={unit === u} onClick={() => setUnit(u)} style={{
                        flex: 1, padding: "10px", borderRadius: RADIUS.sm, fontFamily: F, fontSize: 14, fontWeight: 700, cursor: "pointer",
                        border: `1px solid ${unit === u ? C.primary : C.border}`,
                        background: unit === u ? C.primary : "transparent", color: unit === u ? C.onPrimary : C.text,
                      }}>{u}</button>
                    ))}
                  </div>
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 6 }}>Strong exports in whatever unit you used there.</div>
                </div>
              )}

              {unanswered.length > 0 && (
                <div data-import-needs>
                  <SectionLabel C={C}>{unanswered.length} need{unanswered.length === 1 ? "s" : ""} a choice</SectionLabel>
                  <div style={{ fontSize: 12, color: C.sub, margin: "6px 0 4px", lineHeight: 1.45 }}>
                    Seshd couldn't match these for certain. Pick the exercise, create your own, or skip it — a wrong guess would put those sets on the wrong muscle.
                  </div>
                  {unanswered.map(r => row(r, { raw: r, answer: null, onTap: () => setPicking(r) }))}
                </div>
              )}

              {rawNames.some(r => chosen[r] !== undefined) && (
                <div>
                  <SectionLabel C={C}>Your choices</SectionLabel>
                  {rawNames.filter(r => chosen[r] !== undefined).map(r =>
                    row(r, { raw: r, answer: chosen[r], onTap: () => setPicking(r) }))}
                </div>
              )}

              {matchedAuto.length > 0 && (
                <div>
                  <button onClick={() => setShowMatched(v => !v)} aria-expanded={showMatched} style={{
                    background: "none", border: "none", padding: "4px 0", cursor: "pointer", fontFamily: F,
                    display: "flex", alignItems: "center", gap: 6, color: C.text, fontSize: 13, fontWeight: 700,
                  }}>
                    {matchedAuto.length} matched automatically
                    <span style={{ color: C.sub, fontWeight: 600 }}>{showMatched ? "Hide" : "Review"}</span>
                  </button>
                  {showMatched && matchedAuto.map(r =>
                    row(r, { raw: r, answer: auto[r].name, how: !auto[r].exact, onTap: () => setPicking(r) }))}
                </div>
              )}
            </>
          )}

          {(stage === "importing" || stage === "done") && (
            <div style={{ padding: "30px 4px", textAlign: "center" }} aria-live="polite">
              <div style={{ fontSize: 22, fontWeight: 800, color: C.text, fontFamily: MONO }}>
                {progress.done} / {progress.total}
              </div>
              <div style={{ height: 6, borderRadius: 3, background: C.divider, overflow: "hidden", margin: "14px 0" }}>
                <div style={{
                  height: "100%", background: C.accent, transformOrigin: "left center", willChange: "transform",
                  transform: `scaleX(${progress.total ? progress.done / progress.total : 0})`, transition: "transform 0.2s linear",
                }}/>
              </div>
              <div style={{ fontSize: 13, color: C.sub, lineHeight: 1.5 }}>
                {stage === "importing" ? "Importing — keep Seshd open." :
                  progress.failed ? `${progress.total - progress.failed} imported, ${progress.failed} didn't save. Run the import again to finish — nothing will be duplicated.` :
                  "Done. Your PRs and charts now include your imported history."}
              </div>
              {stage === "done" && <button onClick={onBack} style={{ ...primaryBtn(false), marginTop: 18 }}>Done</button>}
            </div>
          )}
        </div>

        {stage === "review" && (
          <div style={{ flexShrink: 0, padding: "12px 16px calc(env(safe-area-inset-bottom) + 12px)", borderTop: `1px solid ${C.divider}` }}>
            <button onClick={runImport} disabled={unanswered.length > 0 || importCount === 0} style={primaryBtn(unanswered.length > 0 || importCount === 0)} data-import-go>
              {unanswered.length ? `Choose ${unanswered.length} more to import` : `Import ${importCount} workout${importCount === 1 ? "" : "s"}`}
            </button>
          </div>
        )}
      </div>

      <ExercisePickerSheet open={!!picking} onClose={() => setPicking(null)} C={C} store={store} setStore={setStore}
        currentUserId={currentUserId} token={token}
        onSelect={v => { if (picking) setChosen(c => ({ ...c, [picking]: v })); setPicking(null); }}/>
    </EdgeSwipeBack>,
    document.body
  );
}
