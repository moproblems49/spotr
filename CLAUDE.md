# Seshd — project context for Claude Code

## What this is
Seshd is a gym/workout tracker built as a **single-file React + Vite PWA**, shipped to iOS via **Capacitor 8**. Almost all app code lives in **`src/App.jsx`** (very large — ~22,300 lines). Treat that file as the whole app unless told otherwise.

- Repo: `github.com/moproblems49/spotr` → deploys to `spotr-drab.vercel.app` (Vercel)
- Bundle id: `com.seshd.app` · Apple Team ID: `66M7SCD5GA`
- Supabase project ref: `zwsoxvekobvtvsphesef`
- Owned domain: `getseshd.app` — used ONLY for transactional email (Resend SMTP, sender
  `hello@getseshd.app`); the app itself still lives on spotr-drab.vercel.app.
- **There is no Ashley doing separate work.** Mo does all Xcode/TestFlight/Mac-side work himself,
  typing whatever commands/clicks Claude tells him to, on a Mac he has access to that belongs to a
  friend named Ashley. Every "Mac day" walkthrough in this file is Mo at the keyboard, one step at
  a time — never assume a second person is present or needs separately-addressed instructions.
  (Corrected Aug 22, 2026 — an earlier session's "Ashley checklist" framing was wrong; ignore any
  wording below that still addresses a separate "Ashley.")

## Who I'm working with
Mo is **non-technical**. He doesn't write code. So:
- **Write all the code yourself.** Don't ask him to edit files or run complex commands.
- **Don't explain code changes unless he asks.** Lead with what changed and what he needs to do next.
- **Lead with honest tradeoffs.** If something is a bad idea, a lower priority, or can't actually work (e.g. a web app can't post directly to an Instagram story), say so plainly instead of building the wrong thing.
- Keep him moving: end each piece of work with exactly what to do next (commit/push or test on device).

## The workflow (important — follow this every time)
**One change → verify → commit.** Don't batch many speculative changes.

1. Make ONE focused change to `src/App.jsx` (or the relevant file).
2. **Verify it compiles** before moving on:
   ```
   npx esbuild src/App.jsx --bundle --packages=external --loader:.jsx=jsx --outfile=/dev/null 2>&1 \
     | grep -E 'not valid inside a JSX|ERROR' && echo "BROKEN" || echo ok
   ```
   (ignore the `import.meta` notice.) **esbuild REPORTS A STRAY `)}` IN JSX AS A *WARNING* AND
   EXITS 0 — the real Vite/rolldown build fails on it.** Deleting a conditional wrapper and leaving
   its closing `)}` behind therefore passed the compile check, passed `sim_undef`, and only blew up
   at `npm run build` — which, if the next step had been a bundle publish rather than a test run,
   would have shipped nothing at all. Grep for that warning explicitly, or just run `npm run build`,
   which is the only check that agrees with production.
3. For logic changes, verify behavior with a quick Node/jsdom check rather than trusting a string match. Render or parse — don't grep minified data (the muscle-icon base64 and exercise maps produce false grep hits).
4. **Bump the version comment** on line 1 of `src/App.jsx` (e.g. `// v178091716487` → increment the number). This is the Vercel cache-buster — bump it on every change or the deploy may serve a stale build.
5. Commit with a clear message. Push when Mo says he's ready (he often batches the push).

Standard commit/push:
```
git add src/App.jsx
git commit -m "<clear message>"
git push
```
**★ ALWAYS PUBLISH THE OTA BUNDLE WITH EVERY CHANGE** (Mo's standing instruction: "always push the
app"). Pushing to git alone does NOTHING for his phone — the installed app only updates when a new
bundle is published. So finish every change with the publish recipe in `api/app-update.js`:
delete the old zip FIRST → build with the real `.env.local` → `( cd dist && zip -rq
../public/bundles/seshd-<ver>.zip . )` → bump `LATEST_VERSION` **AND `BUNDLE_SHA256`
(they are ONE step — see below)** → `node build/ota_assets_check.mjs <zip> dist` → commit + push. **The parentheses
are load-bearing.** A bare `cd dist && …` strands the shell in `dist/` if any link of the chain
fails, and the Bash tool's cwd PERSISTS into the next command — that is how a later
`rm -f .env.local` ran inside `dist/`, silently missed the real one at the repo root, and left a
live key sitting in the working tree. A subshell cannot change the caller's cwd at all. Same rule
anywhere else a `cd` appears in a chain; always re-check with an ABSOLUTE path afterwards. Bump the version
suffix (…a → …b → …c) each time. Sanity-check the built bundle carries the REAL supabase URL (a
stub-built bundle breaks sign-in for everyone).
**"Delete the old zip FIRST" is load-bearing, and it has been getting missed.** `npm run build`
copies `public/` into `dist/` — so if the previous bundle is still in `public/bundles/` when you
build, it lands in `dist/bundles/` and the new zip contains the OLD ZIP INSIDE IT. Every phone then
downloads both. Measured Aug 2: `2026-07-30l` was 3.8MB and 1.9MB of that was the `k` bundle nested
inside it; built in the right order, `m` is 1.9MB. Nothing breaks — the app ignores the stray file —
but OTA downloads had roughly doubled. If you build before deleting, `rm -f dist/bundles/*.zip`
before zipping. Check with `unzip -l <zip> | grep -E '^ +[0-9]+.*\.zip$'` — that must print nothing.
(Don't grep bare `'\.zip$'`: unzip's own `Archive:  …zip` header line matches it and reads as a
false positive. Size is the faster tell — a correct bundle is ~1.9MB, a doubled one ~3.8MB.)
**★ THE OTA REPLY NOW CARRIES A `checksum`, AND A WRONG ONE BRICKS EVERY PHONE AT ONCE.**
`api/app-update.js` serves `BUNDLE_SHA256`, the lowercase hex sha256 of the published zip. The
plugin hashes what it downloaded and, when that field is non-empty, **DELETES the bundle and
aborts** on any mismatch (`CapacitorUpdaterPlugin.swift:4383`, stat `checksum_fail`). Until
2026-09-02 the endpoint sent nothing, which the plugin reads as "skip verification", so a bundle
corrupted or swapped in transit installed happily. It needs NO Mac and NO public key: with no
`publicKey` configured `decryptChecksum` returns the value unchanged (`CryptoCipher.swift:35`), so a
plain sha256 is what it compares, and the JSON key is literally `checksum` (`InternalUtils.swift:258`,
no CodingKeys remap). **Be clear what it is: an integrity check, not a signature** — it proves the
bundle is the one this endpoint published, not that the publisher was authorised. Real signing needs
a private key held outside the repo with its public half compiled into the binary (a Mac day), and
it is the thing that would actually protect the OTA channel from a compromised GitHub account.
**The hazard it introduces is the reason `ota_assets_check` is now mandatory rather than advisory**:
a stale or hand-edited hash does not degrade to "no check", it makes every device download, reject,
delete and retry forever while the app looks perfectly healthy. Nothing else in this repo can see
that — the web build never calls the endpoint and no sim downloads a bundle. The guard reads both
constants OUT of `api/app-update.js` (a guard that hardcodes the value under test is testing its
copy) and asserts the hash matches the zip, is 64 hex chars, and that `LATEST_VERSION` names the
same file. Red-proofed three ways: one wrong character, a truncated paste, and a version left
un-bumped. Run it after editing those constants, never before.
**Where the "real `.env.local`" comes from in a sandbox session:** it isn't in the repo (the values
live in Vercel), so RECOVER IT FROM THE LAST PUBLISHED BUNDLE — that bundle was built with the real
values, so they're sitting in its JS:
```
cd <scratch> && unzip -qo /home/user/spotr/public/bundles/seshd-<prev>.zip
KEY=$(grep -rohE 'eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}' assets/*.js | sort -u | head -1)
printf 'VITE_SUPABASE_URL=https://zwsoxvekobvtvsphesef.supabase.co\nVITE_SUPABASE_ANON_KEY=%s\nVITE_POSTHOG_KEY=\n' "$KEY" > /home/user/spotr/.env.local
```
Do this BEFORE deleting the old zip. Delete `.env.local` right after the build, and always confirm
`grep -roh 'https://[a-z0-9]*\.supabase\.co' dist/assets/*.js` shows `zwsoxvekobvtvsphesef`, not `stub`.
(VITE_POSTHOG_KEY is deliberately empty in every published bundle so far — analytics is off.)
Shell note: never put `pkill` in a `&&` chain — it kills the whole shell (exit 144) and the rest of
the chain silently never runs. A version bump chained after a `pkill` got skipped exactly that way.
Sibling trap: a background wait-loop polling `pgrep -f run_sims.mjs` MATCHES ITSELF — the pattern
string is in its own command line — so two such loops see each other and spin forever after the
battery exits. Four deadlocked monitors accumulated this way in one session ("I see 4 tasks
running"). Poll a PID file or a marker file, not a `pgrep -f` of a string your own command carries.
In remote (claude.ai) sessions the standing directive is to push every change to BOTH the
session branch AND `main` (`git push -u origin <branch> && git branch -f main HEAD && git push origin main`
— main has always been a fast-forward so far). Version-bump one-liner that avoids hand-editing:
`cur=$(head -1 src/App.jsx | grep -oE '[0-9]+'); sed -i "1s/v${cur}/v$((cur+1))/" src/App.jsx`.
DB changes: apply directly via the Supabase MCP (`apply_migration`/`execute_sql`) — verified RLS
with `SET LOCAL ROLE`/`request.jwt.claims` role-sims; direct HTTPS to supabase.co is blocked by the
sandbox network policy (use MCP, not curl). Vercel note: pushes to main DO deploy — a "404" on a
policy page turned out to be pure browser cache (incognito confirmed live), don't chase deploy ghosts.

**NEVER USE FABLE (Mo, Dec 21 2026).** It ran out of credits mid-audit again (Aug 3 three times,
Dec 20 once), producing nothing each time. Run every audit and every subagent on Opus. The
independence that matters is a FRESH CONTEXT, not the model: cold-context Opus agents have found
real bugs all the way through. If an audit agent fails partway (usage limit, error), say so plainly;
never report a failed run as a clean pass.

## The health sweep (Mo's standing request: "run the sweep", every few days)
A production-side check that needs no Mac and no device. It is NOT the sim battery — the battery
proves the code is right, the sweep proves the LIVE SYSTEM is behaving. Both times it has been run
it found something real that nobody had reported: a mid-review demo corpus that had gone stale
(the reviewer's own account showed an empty muscle map), and 1,650 Postgres errors a day from
`personal_records` upserts that had never once updated a row.
**When Mo says "run the sweep" (or "do a sweep"), do all five:**
1. **Postgres error rate.** `query_logs`, `source='postgres_logs'`, group by
   `log_attributes['parsed.error_severity']`, then by `sql_state_code` + `parsed.query`. A handful
   of errors is normal; hundreds is a bug. **Bursts of a round number (~50) are the tell for a
   client queue replaying a write that can never succeed.** Note: the ClickHouse backend rejects
   `positionCaseInsensitive`/`body` predicates — filter on `log_attributes[...]` equality instead,
   and there is no `body` column.
2. **Security + performance advisors** (`get_advisors`). Check every finding against this file
   before acting: `public_profiles` SECURITY DEFINER, the two redeem RPCs and
   `profile_is_public` are all DELIBERATE. `profile_is_public`'s EXECUTE grant is load-bearing —
   it is called inside six RLS policies, which evaluate with the CALLER's privileges, so revoking
   it would break visibility rather than harden it.
3. **Auth logs** for failed-login spikes or reset-email failures (`source='auth_logs'`).
4. **~~Demo-corpus freshness~~ — RETIRED Aug 31 2026, do not do this by reflex any more.** The
   five content personas were deleted once App Review cleared, so there is no corpus to keep warm
   and no every-few-days re-dating treadmill. `seshdreview` survives as the review login and its
   own content ages too, but that only matters BEFORE A SUBMISSION — re-date it then, not on a
   sweep. What to check here instead: nothing. Skip to 5.
5. **Storage/table growth** — orphaned images, a table growing faster than the user count explains.
   Also run the **orphaned-member_ids** check, which nothing else can see:
   `select count(*) from groups g, unnest(g.member_ids) m where not exists (select 1 from profiles p where p.id = m)`
   — must be 0. Non-zero means an account was deleted without `remove_user_from_all_groups` firing.
6. **The pg_net tripwire** — for the one finding that CANNOT be fixed from here (see Security
   Round 2). `net.http_post`/`http_get` are EXECUTE-able by PUBLIC and the grant is unrevokable
   without `supabase_admin`, so watch the two conditions that would turn it from latent into a live
   unauthenticated SSRF instead. BOTH must stay false:
   ```sql
   select coalesce((select array_to_string(rolconfig,' ') from pg_roles where rolname='authenticator'),
                   '(default: public, graphql_public)') ilike '%net%'            as net_is_rest_exposed_BAD,
          (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
            where n.nspname in ('public','graphql_public')
              and p.prosrc ~* 'net\.http_(post|get)' and p.pronargs > 0)        as public_wrappers_BAD,
          (select count(*) from pg_trigger where tgrelid='net.http_request_queue'::regclass
             and tgname='aaa_pgnet_enqueue_guard')                              as pgnet_guard_MUST_BE_1;
   ```
   The third number is the enqueue guard that makes the unrevokable grant inert (only
   `service_role`/`postgres` may enqueue; anyone else raises). It must be **1** — a guard that
   silently stops existing is the exact disease this file is about. Also note `net._http_response`
   (the stored RESPONSE BODIES of every outbound call) is SELECT-able by `anon`/`authenticated` and
   is likewise unrevokable from here; the guard does not cover it, and the ONLY thing that keeps it
   unreachable is the same `net_is_rest_exposed_BAD` staying false.
   Red-proofed: creating a `public` function that forwards a `text` URL into `net.http_post` takes
   the second number 0 -> 1 (probe rolled back, nothing left behind).
   **AND CHECK THE GUARD IS STILL THERE** — the grant is now made INERT by a BEFORE INSERT trigger
   on the queue (see the entry below). It is lost SILENTLY if that table is ever recreated (a pg_net
   upgrade, or a drop/recreate of the extension), with pushes still working and the protection gone:
   ```sql
   select count(*) from pg_trigger
    where tgrelid='net.http_request_queue'::regclass and tgname='aaa_pgnet_enqueue_guard';  -- must be 1
   ```
6b. **Public views must stay READ-ONLY** (added Dec 22 2026; must return 0 rows). A simple view is
   writable in Postgres, a write through a SECURITY DEFINER view skips the base table's RLS, and
   default privileges re-grant everything if a view is ever dropped and recreated:
   ```sql
   select c.relname, r.rolname from pg_class c cross join pg_roles r
    where c.relnamespace='public'::regnamespace and c.relkind in ('v','m')
      and r.rolname in ('anon','authenticated')
      and (has_any_column_privilege(r.rolname,c.oid,'INSERT') or has_any_column_privilege(r.rolname,c.oid,'UPDATE')
           or has_table_privilege(r.rolname,c.oid,'DELETE'));
   ```
6c. **Nothing in `public` is open by accident** (Dec 22 2026). Expect `anon_writable` = client_errors
   and feedback only, `no_rls` = 0. **New tables, views and functions now start with NO access for
   anon/authenticated** (default privileges revoked, migration `20261222_security_sweep.sql`), so a
   new one needs explicit `grant`s, including EXECUTE on any function an RLS policy calls. A
   `42501 permission denied` right after adding something means a missing grant, not a broken policy.
   ```sql
   select (select array_agg(c.relname) from pg_class c where relnamespace='public'::regnamespace
             and relkind in ('r','p','v','m') and (has_any_column_privilege('anon',c.oid,'INSERT')
             or has_any_column_privilege('anon',c.oid,'UPDATE') or has_table_privilege('anon',c.oid,'DELETE'))) anon_writable,
          (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p')
             and not relrowsecurity) no_rls;
   ```
7. **Activation** — added Sep 15 2026, the day the App Store release went live, because from
   here signups are strangers rather than Mo. It answers the one question that decides what to
   build next: **do people who sign up ever log a workout?** It needs NO analytics, NO tracking
   library and NO privacy-policy change, because both facts are already stored — signup time is
   `auth.users.created_at`, the first logged session is `min(workout_history.created_at)`. That is
   the whole reason to prefer this over switching PostHog on: PostHog earns its place only for
   things that never reach the server (which screen someone abandoned, what they tapped), and we
   are nowhere near needing that.
   ```sql
   select date_trunc('week', u.created_at)::date as signup_week,
          count(*)                               as signups,
          count(*) filter (where exists (
            select 1 from workout_history w
             where w.user_id = u.id
               and w.created_at < u.created_at + interval '7 days')) as logged_within_7d,
          count(*) filter (where exists (
            select 1 from workout_history w where w.user_id = u.id)) as logged_ever
   from auth.users u
   where u.created_at > now() - interval '12 weeks'
     and u.email not like '%@getseshd.app'
   group by 1 order by 1 desc;
   ```
   **The `@getseshd.app` exclusion is load-bearing, not tidiness.** The demo corpus's
   `workout_history` was backfilled and then re-dated several times, so its "first workout" is a
   fiction that would quietly flatter the ratio. Same caveat for any account that came through the
   GUEST MIGRATION: that path stamps `created_at` at migration time, not when the set was logged,
   so a migrated user can look like they activated instantly. Neither distorts the number today
   (one organic signup, `dallas`, who has not logged), but both will the moment there is traffic.
   **Do not read this before there are ~20 signups** — under that it is noise, and acting on it
   would be the "n=1 is not a pattern" mistake. Its value is that it exists BEFORE the users do,
   so there is a baseline rather than a retroactive guess.
   **Baseline at launch (Sep 15 2026): 1 signup in the last 12 weeks, 0 activated.**
8. **The attack test** (added Dec 22 2026). Run ALL of `supabase/tests/attack_test.sql` as ONE
   `execute_sql` call. It makes throwaway accounts, replays every database attack we have found plus
   the normal actions that must keep working, and always ends in an "error" because that is what rolls
   it all back: read the message, `ATTACK TEST PASS (n checks)` or `FAIL: <names>`. **When you fix a
   new hole, add its line there** and check it goes FAIL with the fix removed. The app-side twin is
   `build/pw_hardening.mjs`.
Report findings even when everything is clean; "the error rate went from 1,650/day to single
digits" is the point of running it again after a fix.
**Sweep #3 (Aug 28, ~04:40 UTC), for the next run's baseline:** 950 of 953 daily Postgres errors
were still the personal_records 23505 in replay bursts — but the last burst was 00:00 UTC and the
client's fixed URL can't produce this error at all, so it was the pre-`2026-08-28b` bundle
finishing its run; NEXT SWEEP MUST CONFIRM ~0. Auth logs clean. `client_errors` (a real table —
device-side crash telemetry, worth reading in step 5) had logged nothing in 12 days; its newest
rows are the missing-push-entitlement (Mac-day item) and one pre-fix PROGRAM_TEMPLATES hit.
Two orphaned `post-images` objects (~5.4MB, May 1 + May 29, momo's own, predating the Aug 16
storage-delete work) were DELETED on Mo's say-so — and the method matters, because the obvious
one is wrong. **`DELETE FROM storage.objects` is blocked by `storage.protect_delete()`, and that
guard is right**: the row is only metadata, so a SQL delete hides the file while stranding the S3
bytes forever with the record of where they were now gone. Do not disable that trigger. The
Storage API is the real route and it is UNREACHABLE from this sandbox (no service-role key in the
env; direct HTTPS to supabase.co is blocked by the network policy). What worked: deploy a
disposable edge function that calls `DELETE /storage/v1/object/<bucket>` with the runtime-injected
`SUPABASE_SERVICE_ROLE_KEY`, then invoke it from Postgres via **`net.http_post`** (pg_net is
installed) since the sandbox can't reach the function URL either, and read the reply out of
`net._http_response`. **Hardcode the target paths in the function** so an unauthorized call can do
nothing but re-delete already-doomed files, and retire it immediately after (there is no
`delete_edge_function` MCP tool — redeploy it as an inert 410 stub; `cleanup-orphan-images` is
that stub now and is safe for Mo to delete from the dashboard). Verify orphanhood FIRST by
scanning every text/jsonb column in the public schema for the filename, not just the two columns
you remember — a reference hiding in a jsonb blob would make it a live image. `workout_codes` carries two duplicate permissive DELETE policies ("Users delete own
workout codes" + "own workout_codes") — harmless, consolidate whenever that table is next touched.
The two backup tables show "RLS enabled, no policy" in advisors: that means clients can't read
them at all, which is CORRECT for a backup — not a finding.

## ★★★ MEASURE IT; DO NOT TRUST THE READING (Mo made this the standing rule, Aug 30)
Three times in one session I told Mo something was fixed and the next audit found it was not, and
every one had the same shape: **I concluded from reading the code instead of driving it.**
- the chat-overlay host dead-zone — I fixed ONE call site of a class and reported the class fixed;
- the shared-post merge — the fix was real and `loadUserData` wiped `store.posts` one line earlier,
  so it was inert, and I only found that after patching the WRONG site and watching the check stay
  red (**when a fix does not take, find the code that runs BEFORE it, not a better version of it**);
- "hosts missing from the early returns" — I flagged a bug that instrumenting proved did not exist.
The rule now: **a claim about behaviour is not finished until something ran.** Drive the screen,
instrument the function, print the value, read the log — then say it. And the corollary that keeps
biting: **a probe is code too, so it needs the same suspicion.** In this session alone the probes
produced a single-sample toast check that could not tell "never shown" from "shown and gone", a
kudos check that counted only POSTs when the tap was a DELETE, an absence check satisfied by a
fixture omission, a fixture seeded inside the very window the test policed, and a selector that
matched the screen it was meant to see past. Every one made a real bug look like a passing test.
**Confirm a new check goes RED against the old code before believing it is green against the new.**

## Verification methodology (how we catch regressions)
**Run the whole battery with one command: `node build/run_sims.mjs`** (49 sims, ~90s — count grows as
sims get added; verify with the runner's own summary line rather than trusting a number in this
file). It rebuilds the bundle first (stale bundle = false failures) and reads each sim's real exit
code. `--no-build` skips the rebuild. Use it before any commit touching workout, health, profile,
feed or gesture code. Add `sim_*.mjs` to `build/` and the runner picks it up automatically.

**`node build/run_sims.mjs --pw` also runs the 46 Playwright suites** (+~3min): it builds dist with
STUB env, serves it on :8199, runs every `pw_*.mjs`, then stops the server and deletes `.env.local`
in a `finally` (a lingering stub `.env.local` is how a published bundle ends up unable to sign
anyone in — the delete must never be skippable). These were opt-in-by-memory for a while, which is
exactly how a suite rots; run `--pw` before any commit touching layout, gestures, overlays or the
volume/set/PR maths. **Never chain `pkill` to clean up the server** — it kills the whole shell
(exit 144, cost a run here).

**A new sim/test must be shown to FAIL against the old code before you trust it.** Copy
`src/App.jsx` aside, revert just the fix in place, rebuild the bundle, run it, confirm red, then
copy the good file back. (`git stash` works too but `git stash pop -- <path>` is not valid syntax
and has cost a scramble here — a plain `cp` is safer.) When the old revision doesn't EXPORT the
function under test, an import error is not a red result: measure the old behaviour with a probe
instead, or reintroduce the bug in a scratch copy.

**`git checkout <commit> -- <path>` WRITES *AND STAGES*, and that has silently reverted main.**
Restoring one file from an older commit to prove a test goes red left `src/App.jsx` staged at the
OLD revision; the next `git commit` shipped it, undoing every fix in the session — including an
onboarding crash — and nothing in the output said so. To go back to the working tree's own version
use `git checkout HEAD -- <path>`; better still, `cp` the good file aside first and `cp` it back,
which touches the index not at all. **Read `git status` before every commit in a session that has
reverted a file for any reason.**

**A SCRIPT THAT CANNOT FAIL DOES NOT BELONG IN THE BATTERY.** Two measurement scripts (timing the
swipe's first frame, mapping which screen regions accept a gesture) were dropped into `build/` and
the runner picked them up as `pw_*` suites. They print numbers and exit 0 unconditionally, so they
reported PASS forever and padded the count with two suites that assert nothing. Measurement is
useful — it is how the "laggy swipe" turned out to be a swipe that never started — but keep it in
the scratchpad, or give it a real assertion. The finding belongs in a suite; the probe does not.

**A TEST THAT RE-IMPLEMENTS THE APP'S MATHS TESTS NOTHING.** `sim_recovery_scale` replicated the
recovery formula and pinned the replica to src/App.jsx with regexes; a new confidence cap shipped
and every number in the sim was unaffected, because the replica had never heard of it.
`sim_healthinputs` asserted that regexes still MATCHED source lines, which can only notice a
deleted line. `sim_sleepstage` copied readRecovery's sleep filter and then pinned the copy — a
guard for a guard. All three now import the shipped function; nothing in the battery asserts on
source text. If the thing you want to test isn't reachable, EXPORT it (`readRecoveryFrom(H, now)`,
`recoveryScoreFrom`, `strengthScoreHistory`, `softCap*` all exist for exactly this reason) rather
than copying it into the test.

**Check your fixture reached the screen before believing the result.** A verification script that
looked for the Body Battery sheet on the tracker tab (it lives on your own PROFILE) clicked
nothing, screenshotted the home page, and reported both removals as successful. Scripts here now
fail loudly when the thing under test did not render. Same class: the accent tour's `tapNav` calls
silently did nothing during a live workout — which has NO tab bar — and it re-shot the workout
screen four times under the names feed/discover/profile. Two tests written this way turned
out to be measuring the wrong thing — one asserted on a locator that matched the day-name input,
another double-counted cards because a DOM heuristic matched every ancestor whose textContent
merely *started* with the label. Both printed a confident PASS/FAIL that said nothing about the
app. When a Playwright assertion disagrees with the app, screenshot it and LOOK before changing
the app — twice now the app was right and the test's DOM query was wrong.

There are jsdom simulation scripts that mount the real app bundle and exercise flows. To run one by
hand, rebuild the ESM bundle first (stale bundle = false failures):
```
npx esbuild src/App.jsx --bundle --format=esm --loader:.jsx=jsx --jsx=automatic \
  --outfile=build/app.mjs --external:react --external:react-dom \
  --external:react-dom/client --external:react/jsx-runtime \
  --define:import.meta.env.VITE_SUPABASE_URL='"https://stub.supabase.co"' \
  --define:import.meta.env.VITE_SUPABASE_ANON_KEY='"stubkey"' \
  --define:import.meta.env.VITE_POSTHOG_KEY='""' \
  --define:import.meta.env.DEV='false'
```
(the last two defines are required — without them the bundle throws `Cannot read properties of undefined (reading 'VITE_POSTHOG_KEY')` at import time and every sim fails before it even renders)
Key sims (run ONE per invocation; they take ~1–2 min): a workout-flow sim (logs sets, checks no crash), an editor sim, an auth sim, a profile/readiness sim. Each prints PASS/FAIL-style lines. Use them after any change that touches the workout, profile, feed, or swipe code.

**Harness gotcha (cost a masked failure once):** run sims from the repo's `build/` dir — NOT from an external scratch dir — so the sim and the app bundle resolve the SAME React instance (two copies = invalid-hook crash). `jsdom` is installed `--no-save`, so ANY `npm install` in the repo prunes it — reinstall with `npm install --no-save jsdom` after touching dependencies. And never gate a commit on `node sim.mjs | tail` — the pipe exit code is tail's, not the sim's; run the sim bare or check PIPESTATUS.

To write a new sim, copy the harness header from an existing one (it seeds a guest workout and a female body type), then append the specific interaction + assertions.

### Playwright visual verification (renders the REAL app — use for any UI/visual change)
jsdom sims prove behavior; Playwright proves it LOOKS right. The polish run caught 5 shipped
visual bugs this way (serif-font fallback, cover-scrim smudge, etc.) that no sim would see.
Recipe (worked examples in `build/shots.mjs` (App Store screenshots), `build/polish_tour*.mjs`):
1. Build with stub env — write `.env.local` (VITE_SUPABASE_URL=https://stub.supabase.co,
   VITE_SUPABASE_ANON_KEY=stubkey, VITE_POSTHOG_KEY=) → `npm run build` → delete `.env.local`.
2. Serve: `cd dist && python3 -m http.server 8199 &` — **and do NOT "fix" this into a subshell.**
   It looks like the stranding shape from the publish recipe and is not: in bash `&` terminates the
   whole AND-OR list, so the ENTIRE `cd … && …` already runs in a background subshell and the
   caller's cwd is never touched (measured, including with a deliberately failing `cd`). Wrapping
   it in `( … )` still serves, but the outer subshell exits immediately, so you get an EMPTY `$!`
   and no `jobs` entry — and the only way left to stop the server is `pkill`, which kills the whole
   shell (exit 144). The parentheses belong on the ZIP step, where the chain is synchronous and
   genuinely does strand the shell; they are a regression here.
   The server dies between long steps — re-check `curl -s http://127.0.0.1:8199/` before each run
   or every shot is a Chromium error page.
3. `npm install --no-save playwright-core jsdom` — install BOTH TOGETHER; any `--no-save`
   install prunes the other one. Chromium binary: `/opt/pw-browsers/chromium-1194/chrome-linux/chrome`
   (launch with `executablePath` + `--no-sandbox`; never `playwright install`).
4. Seed a signed-in app via `page.addInitScript`: localStorage keys `seshd_v1` (store JSON),
   `seshd_session`, `seshd_onboarded=1`, `seshd_custom_merge_v1=1`, and optionally
   `seshd_active_session` + `seshd_wstart` for an in-progress workout.
5. Route supabase: FULFILL `/auth/v1/*` (fake token/user JSON — otherwise the app bounces to
   the welcome screen / guest banner) and ABORT `/rest/v1/*` (loadUserData fails gracefully and
   the seeded local store keeps rendering).
6. Driving gotchas: `page.setDefaultTimeout(3000)` or one bad locator hangs the whole tour;
   there are ~9 `aria-label="Close"` nodes — always filter `.locator("visible=true")`;
   the Settings sheet closes via its "Done" TEXT button, the Body screen via the "‹" Back chevron
   (generic Close/Escape do nothing — a stuck overlay makes every later shot identical);
   viewport 428×926 @ deviceScaleFactor 3 = 1284×2778 (the App Store size).

## Conventions & gotchas
- **`C` theme object** holds all colors. Inline styles everywhere — no CSS classes/files, with ONE
  exception: `src/index.css`, which carries exactly three things and each is load-bearing:
  the app-wide `font-family` fallback (same stack as `F`; keep them in sync — any element missing
  an inline `fontFamily` used to render in the WebView's default Times serif, and that shipped on
  ExerciseDetail); `overscroll-behavior:none`; and a dark `background:#0a0a0a` so any pixel a
  transform momentarily exposes (the strip behind the chat screen during an iOS edge-swipe-back) is
  the app background rather than WebView white. Read the comments in it before changing anything —
  they say which rule is the real fix and which is only covering the frames before React mounts.
- **`TYPE` and `RADIUS` are the design scales — and the consolidation behind them is DELIBERATELY
  NARROW.** A design critique called the app "generic AI" and one of its named tells was arbitrary
  geometry. Measured: **37 distinct font sizes** (including 48 uses of HALF-PIXEL sizes — 8.5, 12.5,
  13.5) and **26 distinct corner radii**, nine of them used three times or fewer. What was actually
  fixed: every half-pixel size snapped to an integer, always **DOWN, never up** (down can only make
  text imperceptibly smaller; up can overflow a box that fits today), and the three genuinely
  arbitrary card radii (13/15/28, five call sites) moved onto the scale. What was deliberately NOT
  touched, and why: the 10/11/12/13/14 font cluster is ~800 sites and collapsing it would visibly
  resize text on every screen with no test able to verify the result; and most of the "26 radii" are
  not card corners at all but **circle and capsule geometry** — 17/19 are half of a 34/38px round
  button, 44 is half an 88px avatar, 20/22/26 are pills on short elements, and 2/3/4/5 are
  half-height rounding on thin progress bars. Snapping those onto a card scale changes their SHAPE
  for no design gain. **My own first read of this was wrong and worth remembering**: I reported
  "everything is the same large radius" from memory; measuring found the opposite problem
  (arbitrariness, not sameness) and low containment counts. Measure the geometry before critiquing
  it. Sim: `sim_designscale` (source-level — a stray 12.5px renders fine, breaks no test and is
  invisible in a screenshot, so nothing else in the battery can see it).
- **One easing token: `EASE_NAV`** (`cubic-bezier(0.32, 0.72, 0, 1)`, the iOS decelerate curve).
  The app had grown NINE different curves and no two transitions felt related. Every
  screen-scale movement — tab slide, pushed screens, swipe release, edge-swipe-back, progress
  fills — goes through it. Don't add a tenth curve; and if you add a token, WIRE it, because the
  first attempt declared three and applied raw literals, leaving all three as dead code (two have
  since been removed — `EASE_NAV` is the one that's real).
  **Correction, measured Aug 18: "one easing token" was never true of the whole app, and this entry
  overclaimed.** `npx impeccable detect` found **nine live `cubic-bezier(0.34, 1.56, 0.64, 1)`
  overshoot curves** — a third family the consolidation never touched, because it only swept
  SCREEN-SCALE movement. They sit on `PullToRefresh`, `AnimatedNumber`, `SwipeToDismissRow`'s
  release, the done-tick pop, and — via the injected stylesheet's bare `button { }` rule — EVERY
  BUTTON PRESS IN THE APP. So the accurate statement is three families: `EASE_NAV` for navigation,
  `EASE_EXIT` for leaving, and an unnamed spring for press/release feedback. Whether the spring
  should stay is a taste call and is NOT settled — a 0.14s overshoot on a button press is close to
  invisible, but it is the app's most-fired transition and it is not tokenised. Don't silently
  "consolidate" it away; the nine sites are deliberate-looking and changing them alters how every
  tap in the app feels.
- **EVERY BOTTOM SHEET GOES THROUGH `<Sheet>`.** Two of the app's nineteen sheets animated in and
  NONE animated out, so seventeen popped into existence and all nineteen vanished on a frame — the
  same "did I break it?" feeling as an unanimated navigation. `Sheet` (near `SHEET_MS`) owns the
  mount delay, the backdrop fade, the translate, the unmount timer and the portal; a sheet built by
  hand will drift out of sync within a release. **`EASE_EXIT`** (`cubic-bezier(0.4, 0, 1, 1)`) is
  the second and last curve in the app and exists only for LEAVING: entering decelerates into
  place, leaving accelerates away. Using `EASE_NAV` to exit makes a sheet lurch off the mark. The
  migration itself shipped four regressions caught by audit, all the same shape — a sheet whose
  close path went through the old local state instead of the new `open` prop — so when migrating
  one, drive it on screen and close it, don't just read the diff.
- **A `<Sheet>` that must survive a re-render keeps its draft on the OWNING state object, not in a
  sibling `useState`.** The finish sheet's caption and photo live on `workoutSummary`
  (`captionDraft`, `photoDraft`) precisely so clearing `workoutSummary` clears them, and a draft
  can never leak onto the next workout's share.
- **Animate `transform: scaleX()`, never `width`.** Four progress bars animated width, which forces
  layout + paint every frame; the rest-timer bar does that 4×/sec for the whole rest period. They
  use `transformOrigin:"left center"` + `scaleX()` + `willChange:"transform"` now, which the GPU
  composites. Parents already clip with `overflow:hidden` + radius so rounded ends still work.
- **Section headings render through `SectionLabel`** — they had drifted into two sizes and two
  letter-spacings across History and Profile.
- **Don't reintroduce a global `font-size:16px !important` on inputs.** It was there as the standard
  stop-mobile-Safari-zooming-on-focus trick, but `!important` beat every inline `fontSize` in the
  app (exercise notes rendered larger than their own labels). The native shell locks zoom at the
  viewport, so it bought nothing. There's a plain 15px FLOOR now for inputs that set no size of
  their own; inline styles win. Caveat recorded in the code: mobile Safari ignores
  `user-scalable=no`, so focus-zoom returns if the WEB build ever gets real users.
- **A FREE IDENTIFIER IS A `ReferenceError`, AND NOTHING IN THIS TOOLCHAIN REPORTS ONE.** esbuild
  resolves IMPORTS, not free variables, and there is no linter — so a name that binds to nothing
  compiles clean, ships, and only fails when that line runs, into a swallowing catch or the error
  boundary. Two were live on main simultaneously (found Aug 15): `PROGRAM_TEMPLATES`, deleted by
  90927ed as collateral damage while its three references stayed — it is read at the TOP OF THE
  `Onboarding` COMPONENT BODY, so **every new signup got "Something went sideways" instead of the
  first screen for twelve days**, and "Browse templates" crashed too; and `todayMs`, read twice in
  `buildCoachContext` but declared only inside a DIFFERENT function, so the Weekly Review always
  threw and the caller's catch turned it into a silent "error" state — that feature had never once
  worked. `sim_undef` (+ `undef_scan.mjs`) is the standing check: it transforms the JSX away and
  walks the scopes with acorn. **Run it after deleting anything** — the failure mode of a deletion
  is a survivor reference, and grep for the symbol is the cheap version of the same check.
- **A prop you forgot to pass is a `ReferenceError`, and a surrounding `catch` will eat it.**
  `WorkoutTracker` referenced `isGuest` twice without receiving it as a prop and with no
  module-level binding, so both lines threw into a swallowing catch: `pr_events` was NEVER synced
  to the server (Wrapped read "0 PRs" for weeks that had real ones) and `hr_summary` never reached
  it either. Nothing logged, nothing looked broken. When a sync "just doesn't happen", check the
  component actually receives every identifier it names before looking at the network.
- **★ A BARE `setStore` WITH NO SERVER WRITE IS ERASED BY THE NEXT REFRESH — THIS IS THE DOMINANT
  BUG CLASS IN THIS APP.** `loadUserData` REPLACES 28 store keys WHOLESALE from the server, and it
  runs on boot and on every foreground. So anything written only to the phone looks perfectly saved
  — it renders, it survives a tab switch — and is silently gone on the next launch. Two shipped
  this way: **the onboarding starter program** (bare `setStore`, never POSTed, so every new user
  landed on "No active program" a minute later) and **"Import a program by code"** (POSTed a base36
  `uid()` into a `uuid NOT NULL` column with no `user_id`, failed 22P02 into a `.catch(devError)`,
  and showed a "Program imported" toast anyway). Rules: every user-visible change writes to the
  server in the same handler; a write that can fail must surface the failure, never toast success
  from the optimistic path; and mint a real UUID for any id that lands in a uuid column
  (`asUuidOrNull`). All 28 keys have since been audited against `loadUserData`; the only
  deliberately local one is `historyInteractions`, which has no table at all. Sims:
  `pw_persistence` (drives real settings and asserts a matching write left the client) and
  **`pw_journey`**, which walks signup → onboard → start → log → finish → share → RELAUNCH against
  a STATEFUL stub server that returns only what the client actually sent it. A local-only write
  cannot survive that reload, which is exactly the mechanism all three bugs used.
- **A STUB THAT ACCEPTS ANYTHING CANNOT CATCH A SCHEMA BUG.** `pw_journey`'s server models the real
  column types — it 400s a non-uuid `id` (22P02) and a missing `user_id` (23502) — because the
  import-by-code bug was precisely a write the DB rejected and the client reported as success. If
  you add a table to a test stub, model its NOT NULLs and its id type.
- **UI NOTHING CAN OPEN IS INVISIBLE TO EVERY OTHER CHECK.** `showGroupShare` had a complete picker
  sheet, a complete `finishWorkout` fast path and a "Back" button returning to a modal it was never
  opened from — and `setShowGroupShare(true)` did not exist in ANY commit. The whole feature shipped
  dead and sat that way for six weeks. `build/deadui_scan.mjs` (+ `sim_deadui`) walks the
  JSX-transformed AST for two shapes: a `useState` setter that can never be called with anything
  truthy, and a PascalCase component declared and never referenced. Its own first version MISSED the
  bug it was written for — a destructured setter binds inside an `ArrayPattern`, which the naive
  "is my parent a declarator?" test read as a reference and skipped — so it now pre-collects binding
  sites, treats `useState(true)` as already-open, and refuses to conclude anything about the 20
  setter names this file declares more than once. It prints what it did NOT examine; read that line
  before treating a clean run as "no dead UI anywhere".
- **`alignItems:"center"` on a scrollable backdrop clips the TOP of an over-tall child**, not the
  bottom — so a tall modal loses its header and close button under the status bar. Centre with
  `margin:auto` on the card and let the backdrop scroll.
- **Pluralize user-facing counts** (`{n} member{n===1?"":"s"}`) and **suppress zero/meaningless
  deltas** ("▲ 0% volume", "+225 over your previous best" on a first-ever PR — `hitPRs` carries a
  `firstEver` flag for this). Both classes of bug shipped once; check for them in new stat UI.
- **★ A NUMBER UNDER A "THIS WEEK" HEADING MUST BE WINDOWED, AND `store.prs` IS A LIFETIME MAP.**
  Mo: "Friends Activity says I have 57 PRs this week." He had exactly 57 rows in `personal_records`
  — one per exercise he has EVER set a PR on. **Two independent counters made the same mistake on
  the same screen**: his own row read `Object.keys(store.prs).length`, and the friends' query was
  `personal_records?user_id=in.(…)` with **no date filter at all**. Neither had anything to do with
  the week the heading named. `store.prs` / `personal_records` are CURRENT BESTS (one row per
  exercise, overwritten in place); the dated PR-hit log is **`store.prEvents`** / the `pr_events`
  jsonb, which is what Wrapped already counts — use it for anything time-boxed, and **dedupe by
  exercise name** so a lift that sets a weight PR and an e1RM PR in one session counts once.
  **The server-side half needed a DB fix, not a client fix.** `personal_records.updated_at` had
  `DEFAULT now()` and no trigger, and the client upserts `{user_id, exercise_name, weight_lbs}`
  with `Prefer: resolution=merge-duplicates` — **PostgREST's on-conflict UPDATE only touches the
  columns present in the payload**, so `updated_at` froze at the row's first insert and was
  unusable as a window. Proven on live data: a PR event dated 2026-08-10 whose row still read
  2026-05-22. Fixed with a `personal_records_touch_updated_at` BEFORE UPDATE trigger (bumping only
  when `weight_lbs is distinct from old.weight_lbs`, so a no-op re-sync can't fake a PR) plus a
  one-time backfill that moves `updated_at` FORWARD only and only to a date backed by a real
  `pr_events` row. A trigger rather than a client change on purpose: it is true for every
  already-installed app version. momo's count went 57 → 2. Sim: `pw_weeklyprs`.
- **★ CORRECTING LOGGED DATA MEANS FIVE SURFACES, NOT ONE — AND THE PHONE IS THE ONE THAT BITES.**
  Mo, Aug 19: "All my t-bar rows have an extra 45 lbs, can you go through my whole history and fix
  it?" — then, unprompted, "for tbar it's my fault, I added 45 to all my reps." **Not an app bug**:
  the code already knows a T-bar is one-sided (`isOneSidedBarbell`, "the bar doesn't add resistance
  — the user enters total plate weight directly") and never adds bar weight to a logged value. He
  had been typing the total including the lever. Corrected 44 sets across 14 sessions (2026-05-10 →
  08-05), which turned a 90→135 "progression" into a real 45→90 one. What that touched, and why
  each one mattered:
  1. `workout_history.exercises[].sets[].weight` — **STRINGS** here.
  2. `personal_records` — set to the true corrected best (90), not `stored − 45`: the stored 120 was
     already stale (history held 135), so blind subtraction would have preserved a wrong number.
     **The `personal_records_touch_updated_at` trigger has an ELSE branch that forces
     `new.updated_at = old.updated_at`**, so a normal UPDATE cannot restore the date — it has to be
     disabled around the restore. Skipping that would have stamped `updated_at = now()` and made a
     three-month-old lift count as a PR set THIS WEEK, straight back into the "57 PRs" bug.
  3. `profiles.pr_events[].weightLbs` — a **NUMBER**, unlike (1).
  4. `posts` / `group_posts` workout cards — `sets[].w` is a NUMBER, and the card's own `volume`
     has to drop by `45 × reps` or the card contradicts its own set ledger. `group_posts` has a
     `trg_enforce_group_post_author_edit` trigger; satisfy it by setting `request.jwt.claims` to
     act AS the author rather than by disabling a security control.
  5. **`store.prs` / `prsE1rm` / `prsVolume` ON THE PHONE — the one a server-side fix cannot reach.**
     `loadUserData` rebuilds all three from history and then MAX-MERGES the in-memory copy over the
     top (deliberate: it stops a failed PR upsert from losing a real best), and that copy is
     rehydrated from localStorage every boot — so the inflated 135 wins that max **forever** and the
     whole correction looks like it never happened. `migrateTbarPRs` (one-time, flag
     `seshd_tbar_pr_reset_v1`) strips the t-bar keys **inside `loadStore`, before hydration**, so the
     normal rebuild produces the corrected value with no special-casing. Sim: `pw_tbarpr`.
     **The first version ran as a `useEffect` after mount and `pw_tbarpr` caught it failing two
     ways**: it stripped the key AFTER `loadUserData` had already rebuilt it (so the PR was simply
     MISSING for the rest of that session) and a later persist of a stale snapshot put the inflated
     value straight back on the next launch. A migration that must beat the hydration cannot run
     after it.
  Method notes worth reusing: **back every affected row up to a table first**
  (`tbar_fix_backup_20260819`) — it made a mid-migration rollback a one-liner when the first pass hit
  a bad card; **guard the arithmetic on the value's plausible range** (one legacy card stored
  `{r:90, w:10}` — reps and weight swapped at write time years ago — and an unguarded `−45` turned
  its 10 into **−35**); and **only write a field the row already had** (a card with no `volume` key
  gained one reading `−1395`, which `PostCard` gates its VOL tile on). Verify by joining old to new
  on a REAL key — the first verification used `row_number() over ()` with no ORDER BY, which is
  non-deterministic across two queries and reported 10 of 44 sets correct on a migration that was
  actually perfect.
- **★ A DUAL-ASSESSMENT DESIGN CRITIQUE ON ONE SCREEN FOUND A REAL DUPLICATED-MAP BUG NEITHER
  DETECTOR WAS LOOKING FOR.** `/impeccable critique` on the Day Preview screen (`DayPreviewModal`)
  ran an LLM design review and a detector/browser-evidence pass independently; the detector's own
  rules (contrast, tap targets, generic anti-patterns) found nothing here that wasn't already a
  documented deliberate choice — but rendering the screen with a FULLER fixture than either
  scanner used on its own (an exercise on every muscle group, not just the ones visible in one
  screenshot) surfaced that the muscle→colour map for the left-accent stripe was **hand-copied
  into two places** (this screen and the day editor one tap away) and had drifted: this screen's
  copy was missing `"rear delts"` entirely (silently fell back to grey) and both copies mapped
  Quads and Hamstrings to the identical green (a leg day's stripes couldn't tell them apart).
  Same shape as the plate-colour bug — one map answering a question for two different callers.
  Fixed with one shared `muscleStripeColor(muscle, isDark)` + `MUSCLE_STRIPE_COLORS`/
  `MUSCLE_STRIPE_INK` (the light-theme deepened variants, same `accentInk` trick, since several of
  these hexes read fine as a small fill but fail 3:1 as a thin stripe on white — shoulders measured
  1.31:1). Shoulders itself was also byte-identical to `C.accent`, so the stripe, the icon tile, the
  rep chip and the "?" button all rendered the exact same lime on a shoulders exercise — moved to a
  fuchsia sitting in the widest open hue-gap between the other 12 categories.
- **A BADGE'S TEXT CAN BE HIGH-CONTRAST AND THE BADGE STILL BE INVISIBLE.** The Day Preview's PR
  tag was white text on a near-black fill (`#0A0A0A`) — 19.8:1 text contrast, genuinely excellent —
  but that fill measured **1.17:1 against the dark card it sits on**, so the badge SHAPE didn't
  read as a badge at all, while the rep-range chip beside it (a number that never changes) got the
  loud accent-tinted pill and visually won the row. Text contrast against its own fill is not the
  same question as a graphical object's contrast against what it sits ON. Fixed by swapping which
  element gets the loud treatment: the rep range is now plain text, and the PR badge uses `C.gold`
  (this app's existing PR/trophy colour) as a solid fill, which pops on both themes (10.16:1 / 4.93:1
  against the two card colours) instead of receding into one of them.
- **A LOOKUP KEYED ON A NUMBER THAT MEANS TWO THINGS IN TWO UNITS IS WRONG FOR ONE OF THEM.** The
  plate-disc colours were one map keyed on the plate NUMBER, shared by lbs and kg — but `25` is
  green in pounds and RED in kilos, and `10` is white in pounds and GREEN in kilos, so it could
  only ever satisfy one system. It shipped painting a 25kg plate green. Worse, because two kg
  plates (25 and 15) collapsed onto the same entry, a kg user's barbell diagram drew **two
  different plates in identical colours** and the legend beside it was simply false. `plateColor(p,
  unit)` takes both now, and `sim_platecolors` asserts no two plates within one unit share a
  colour. The colours themselves follow the IWF/IPF competition code, which is what a gym with
  coloured bumpers actually racks: kg 25 red / 20 blue / 15 yellow / 10 green, lbs 45 blue / 35
  yellow / 25 green. **The small change plates are deliberately INACCURATE** — a real 10lb/5kg is
  white and a 2.5lb is black, and each vanishes into one of the two theme surfaces. Anywhere a
  number indexes a physical thing, check whether the unit changes what that number IS.
- **A SATURATED FILL CANNOT CARRY CONTRAST ON BOTH THEMES — GIVE IT A RIM INSTEAD OF DARKENING
  IT.** The first cut of the plate colours shipped the accurate yellow and `sim_platecolors` caught
  it at **1.76:1 against the light theme's near-white card**, well under the 3:1 WCAG floor for a
  graphical object; a 9px yellow disc on that surface is invisible. The trap is the obvious fix:
  darkening the yellow until it clears 3:1 on white lands in olive-brown and stops being the
  plate's colour, which defeats the whole point. `PLATE_RING` (`inset 0 0 0 1px rgba(0,0,0,0.3)`)
  separates disc from surface without touching the fill — and it is what a real bumper plate looks
  like anyway. Fixed translucent black rather than a theme token on purpose: on light it does the
  work, on dark the fill already has the contrast and the rim just crisps the edge. Generalises:
  when a brand or real-world colour fails contrast, add a boundary, don't repaint the thing.
- **RUN `sim_undef`, NOT `undef_scan` DIRECTLY — AND NEVER EDIT BY STRING INDEX.** Both bit in one
  change. Deleting `DAY_COLORS` left one survivor reference (a `boxShadow` glow past column 165, so
  a `cut -c1-165` grep never showed it), which is a live ReferenceError; `node build/undef_scan.mjs`
  run on its own reported **"No unresolved identifiers"** while `node build/sim_undef.mjs` found it
  immediately — the sim rebuilds the transformed file first, so the bare scanner can read a stale
  one. The battery is the authority. Separately, the edit that was supposed to fix that button used
  `s.index(prefix)` to locate it, and the prefix also matched an EARLIER button changed moments
  before — so the replacement landed inside a COMMENT, silently, and the real button kept its broken
  `color:"#fff"`. `git diff` caught it. Replace on a unique full string with a `count == 1` assert;
  an index-based edit into a 25k-line file will eventually find the wrong occurrence.
- **★ THE DAY PREVIEW'S CARDS ARE GONE — THE FIRST DELIBERATE "LESS CONTAINMENT" CHANGE, AND THE
  HIERARCHY WAS THE REAL BUG.** Mo, from a screenshot: "I feel like it needs to be changed/redone."
  The screen was five identical maximal cards — rounded container + drop shadow + 4px muscle-coloured
  left rail + a 42px tinted muscle-icon tile — which is the **accent-rail-on-a-rounded-card** tell by
  name, five times, under three more rounded stat tiles. But the sharper problem was ranking, not
  decoration: the loudest element on every row was the **gold PR badge**, a lifetime best that may be
  months old, while the line you actually load off — `Last: 105×9 · 105×6` — was the smallest, dimmest
  text on the card. You open this screen to answer "what do I put on the bar today"; the design
  answered "here is a trophy". Now: hairline dividers instead of per-row containers, the muscle group
  as ONE dot (same `muscleStripeColor`, no rail + tile + word saying it three times), `Last` promoted
  to the visual anchor (mono, tabular, its own small label), the PR reduced to gold text + a trophy
  glyph, and the three stat tiles flattened to one baseline line. **What was deliberately NOT done:**
  the "?" became a ghost circle rather than being deleted in favour of a tappable row — that changes
  interaction and a11y semantics on a live screen, and this was already a large enough single change.
  **Two contracts constrain any future edit here, and they are why the guards survived a full visual
  rewrite**: `pw_daysets` finds the div whose text is exactly `total sets` and reads its
  `previousElementSibling`, so the VALUE must stay the label's immediately-preceding sibling; and the
  rep chip must stay a `<span>` whose text matches `N×range`, because the chips' set counts are
  asserted to SUM to that tile. Restyle around them — do not rewrite the test to fit a layout, which
  would retire the only alarm on the "71 total sets" bug. `sim_designscale` also caught this work
  mid-flight: the first cut introduced `9.5/11.5/13.5px` font sizes and a `13` radius. Half-pixels and
  anything under 10px are retired app-wide; a stray `12.5` renders fine, breaks nothing else and is
  invisible in a screenshot, so that source-level check is the only thing that can see it. The 26px
  round button uses `borderRadius:"50%"`, not `13` — circle geometry should say so rather than look
  like a card corner sneaking back onto the scale.
  **A dual-assessment `/impeccable critique` then scored the shipped result 31/40 and drove five
  follow-ups, all now in.** The design-review half and the detector/browser half ran isolated; the
  detector found ZERO in-scope findings (the flattening removed the shapes it hunts) and the browser
  half measured a clean bill (fonts on scale, no contrast failures, dots over 3:1 both themes). The
  five UX fixes: (1) **the overlay had no edge-swipe exit** — chat/Messages/Activity all wrap
  `EdgeSwipeBack` and this one didn't, leaving a 36px top-left Back as the only way out (both
  assessment halves flagged it independently). Wrapped now, Back/Share got `.seshd-hit` halos, and
  **the share modal had to move to `createPortal(…, document.body)`** because `EdgeSwipeBack`'s
  `willChange:"transform"` makes a containing block for fixed children — the documented
  followers-sheet trap, caught before it shipped rather than after. (2) **the `Last` line sorted sets
  by weight and sliced to 3**, so a 4-set session read as 3 re-sequenced sets under a "4×…" chip,
  hiding back-off/pyramid patterns — it shows performed order with a muted `+N` now. (3) **edit mode
  was still the pre-redesign card kit** (rounded cards, MuscleIcon tiles, blue dashed add button) —
  flattened to the same dot+divider list, only the fields differ. (4) **a zero-exercise day rendered
  a void with a live Start button** that began an unloggable empty session — empty state + the CTA
  relabels to "Add exercises to start" and opens the editor. (5) **dot + muscle word + a header
  already naming the groups was triple encoding**, and on a noted row the word and note blurred at
  equal weight — the word yields to the note when one exists. Sim: `verify_critique_fixes` drives all
  five (performed-order `Last`, real edge-swipe TouchEvents, empty-day CTA routing to edit, flattened
  edit rows, portaled share modal), and two of its own first-draft assertions were probe bugs, not
  app bugs (the overlay-finder matched on day-name text that becomes an `<input>` in edit mode;
  `NoteField` is a textarea, not an input) — verified against the app before trusting either.
  **A dual-agent `/impeccable critique` was then run against the SHIPPED redesign** (design-review
  half + detector/browser-evidence half, isolated): score **31/40 Good**, up from the pre-redesign
  screen's **20/40** (trend persisted at `.impeccable/critique/…__src-app-jsx-daypreviewmodal.md`).
  The detector found ZERO in-scope findings (the flattening removed the shapes it hunts); the browser
  half measured fonts on-scale, zero text-contrast failures both themes, and the muscle dots above
  the 3:1 graphical floor both themes. Every P1/P2/P3 it raised had ALREADY shipped in `…y` (the
  critique reviewed bundle w/x, pre-fix) — so the only NET-NEW work it drove was **the share modal**,
  which was hardcoded dark (black bg, white ink, `rgba(255,255,255,·)` surfaces) on BOTH themes — a
  jarring black card on the light app, and it also took **no focus on open** (a VoiceOver user who
  tapped Share was left reading the exercise list underneath). Fixed by threading a theme-inverted
  palette through the whole modal (`sBg`/`sInkRGB`/`sInk` for the card + every translucent surface,
  `sAccBg`/`sAccInk` for the inverted PRIMARY fill on the icon tiles and Share button — white-on-dark
  / dark-on-light so the CTA stays loud on both) and giving the card `role="dialog"
  aria-modal="true"` + a `shareCardRef` focused via a `useEffect` keyed on the OPEN transition only
  (`[!!shareModal]`, so the picker→code stage change can't re-steal focus). The dark card is
  byte-identical to before; light is now a normal surface card. Sim: `verify_sharemodal` (asserts
  role=dialog, focus-on-open, and that the card bg DIFFERS between themes and is not the old
  near-black on light). **A cold-context audit of that share-modal change then found the ONE thing
  both guards were blind to: the light theme's muted TEXT.** The translucent-ink alphas (0.5 kicker,
  0.55 captions, 0.4 chevron) were copied byte-for-byte from the dark card and had only `sInkRGB`
  flipped to dark — but an alpha calibrated as light ink over near-black FAILS AA as dark ink over
  white (the same "re-measure every hardcoded colour when the surface changes" class as the muscle
  dots). Measured on light: caption 4.03, kicker 3.54, chevron 2.61 — all under the 4.5:1 text / 3:1
  graphical floors, all comfortably passing on dark. Fixed with three light-boosted TEXT tokens
  (`sKick`/`sMut` at 0.66 → ~5.8-6.1:1, `sChev` at 0.5 → ~3.4:1); dark values are byte-identical, and
  the surface/border alphas (0.06/0.08/0.12) stay on `sInkRGB` untouched — they carry no contrast
  requirement. `pw_sharemodal` was extended to alpha-composite each muted text over its real bg stack
  and assert AA on the LIGHT theme specifically (goes red at the old 4.03/3.54/2.61) — because the
  card-bg-only assertion it shipped with, and `sim_a11y`'s token sweep, both miss text painted from
  literals. **The lesson repeated: theming a hardcoded-dark surface means re-measuring every alpha as
  the surface flips, not just swapping the ink.** **Two provocations were deliberately declined by Mo**: rebalancing so LAST
  (the anchor) rather than the PR owns the row's colour — the quiet gold PR is intended motivational
  value — and adding a duration estimate to the summary line (the screen was just decluttered).
  **A self-critique of the shipped result then found three more, and the lesson is that flattening a
  layout re-opens questions the old layout had already answered.** (1) The status stat rode in the
  same value+label array as the two counts, which reads correctly STACKED in a tile and became the
  run-on **"New first time"** once inlined — a pattern can be right in one geometry and ungrammatical
  in another, so re-read the words after any layout change, not just the pixels. It is a plain
  phrase now ("Done 4d ago" / "First time") and only the counts keep the pair shape. (2) The freeform
  `ex.note` was styled as a bordered chip sitting next to the bordered set-target chip, so a
  PRESCRIPTION and a USER NOTE became visual siblings — the duplicated-map problem in design form.
  The note is plain italic muted text now. (3) The "?" was quieted from a filled box to a ghost
  circle but was still a permanent right-hand COLUMN repeating once per exercise; quieting a
  repeated control does not fix the fact that it is repeated. **The row is now the button** and a
  single muted `›` carries the disclosure — which also improved a11y rather than costing it, since
  the row takes its accessible name from its own text and there is no icon-only control left to
  label. Verified by driving a real tap through to the exercise detail; `sim_a11y` clean.
  **Measurement note worth keeping:** the critique's first contrast pass reported the exercise name
  as 13px when the source says 15px, because the query hit the workout tab UNDERNEATH the overlay —
  the documented "an overlay does not remove the DOM beneath it" trap, hit again. The tell was the
  number disagreeing with the code. Scope measurements to `[data-fullscreen-overlay]`. That same
  pass also flagged the Edit button as failing contrast, which was an artifact of the ratio helper
  not compositing an alpha background — do not report a colour finding without compositing. Settled
  properly afterwards: `C.accentSoft` + `C.accentInk` composites to **9.56:1 dark / 6.34:1 light**,
  the documented value for that pair, so the Edit button was never a contrast problem. The
  "buttons go neutral" rule targets a FILLED `background:C.accent` with white on it (1.31:1), not a
  tint — don't conflate the two.
  **★ MOVING A COLOURED DOT/STRIPE FROM `C.surface` TO `C.bg` CAN BREAK ITS CONTRAST, AND NO TEST
  HERE CAN SEE IT.** A cold-context audit of the flattening caught the one real regression it
  introduced: `MUSCLE_STRIPE_INK` was calibrated when the muscle colour sat on a white CARD, and
  removing the cards moved the dot onto the warm off-white CANVAS (`#f6f5f3`). A darker ground needs
  a darker ink, so four of the five slipped under the 3:1 graphical floor — triceps 3.07→2.82, quads
  3.12→2.87, calves 3.26→2.99, core 3.25→2.98 — with biceps left at 3.01 and no margin. All five
  deepened; the new values clear 3:1 on the canvas AND score higher on white (3.38-3.40), so the day
  editor that shares this map via `muscleStripeColor` only improves. **`sim_a11y` cannot catch this
  class**: it sweeps theme TOKENS against `bg`/`surface`, and this is a hardcoded palette — the same
  blind spot the plate-colour work hit. When a redesign changes which SURFACE an element sits on,
  re-measure every hardcoded colour on it, not just the tokens.
  **A row that becomes a `<button>` inherits its whole text as its accessible name.** The same audit
  found the PR had quietly lost its word: dropping the literal "PR " was right visually (the trophy
  carries it, and the row is scanned rather than read), but with the row now a button, a screen
  reader heard a bare "225lbs" adjacent to the exercise name. An `aria-label` on that span restores
  "Personal record 225 lbs" without putting the word back on screen. Check the accessible NAME, not
  just the pixels, whenever a container becomes interactive.
  **And a booby trap in the guard itself, worth the general rule.** `pw_daysets`' rep-chip selector
  was `/^\d+×\d/` — unanchored at the tail, so it also matches the redesigned "Last" span
  ("225×9   220×6   215×6"). That fixture seeds no history, so it has never fired and the check has
  always passed; but adding history to the fixture later would have failed the chip COUNT with a
  message about rep chips, pointing at entirely the wrong thing. Anchored at both ends now, which is
  strictly tighter — nothing that matched before stops matching. **A regex that is accidentally
  right because of what the fixture omits is a future misdiagnosis, not a passing test.**
- **THE 7-COLOUR DAY RAINBOW IS GONE, AND THE REASON GENERALISES: A PALETTE THAT ENCODES NOTHING
  COMPETES WITH THE ONES THAT DO.** `DAY_COLORS` (violet/blue/green/amber/red/cyan, indexed by the
  day's POSITION in the program, declared twice) painted the day preview's hero band and both Start
  buttons. It was the only palette in Seshd carrying no meaning — the day is NAMED on the same line,
  you see one day at a time so the colour can't be compared to anything, and its 7th entry repeated
  its 1st so days 1 and 7 collided anyway. Worse, it fought the colour language that IS real on that
  screen: the per-exercise muscle stripes. The band is `C.surface` now and both CTAs are the neutral
  `C.primary`/`C.onPrimary` filled button, so the only colour left on the screen means something.
  **Everything else in this app's colour is earned** — muscle groups, plate weights, PR/progress
  volt — so before adding a palette, say what a reader learns from it.
- **`accentInk` IS ACCENT-AS-TEXT; `accent` IS ACCENT-AS-FILL. THEY CANNOT BE THE SAME VALUE ON THE
  LIGHT THEME.** Light `accent` (#65a30d) was picked to read as a FILL on white. Used as TEXT it is
  **3.09:1 on a white card and 2.77:1 on its own `accentSoft` tint** — under the 4.5:1 floor, on
  real functional text (the day preview's rep-range chips, "+ ADD EXERCISE", the Edit label, the
  "?" buttons). `accentInk` is lime-800 (#3f6212) on light: 7.08:1 on white, 6.34:1 on the tint,
  still reads as the brand green rather than grey. On dark it is just `accent`, because volt on its
  own tint is already 9.56:1. **Anywhere `C.accent` is a `color:`, it should be `C.accentInk`.**
  The two local `const BLUE = C.accent` aliases that hid this are deleted — a variable named BLUE
  holding lime is how the next one gets written. (A stray `#2563eb44`/`#BFDBFE` dashed border
  survived on "+ Add Exercise" from before the lime pass, blue box around lime text; fixed too.)
- **★ A TILE'S LABEL IS A CLAIM ABOUT WHAT THE NUMBER COUNTS, AND THE DAY PREVIEW'S DIDN'T.**
  Mo's Push B read **"8 exercises · 71 total sets"**. The tile was
  `exercises.reduce((a,ex) => a + (parseInt(ex.reps)||3), 0)` — it summed the **REPS** field, so
  `parseInt("10–15")` contributed 10 and the number was the sum of the low end of every rep range.
  His real answer was ~24. **The reason it survived: the built-in templates write reps as `"4×5–8"`,
  and on that shape `parseInt` happens to grab the leading SET count, so the tile is accidentally
  correct** — every template day looks right, and so does any fixture copied from one (the first
  fixture written for this audit read a plausible "20" for exactly that reason). It only misreports
  for a day whose reps are a bare range, which is what the day editor writes. `progSetCount(ex)` is
  the one definition and already existed; this was a seventh inline copy that didn't even compute
  the right quantity. Sim: `pw_daysets`, which seeds BOTH rep shapes because a one-shape test
  cannot see this bug. Same family as the 57 PRs: read the label, then check the number answers it.
  **The rep chip beside each exercise had the mirror problem**: it rendered `ex.reps` RAW, so a day
  written with bare ranges showed "5–7" and the set count appeared nowhere on the screen at all.
  `progSetsReps(ex)` is the one definition — `progSetCount` for the N, `ex.reps` with any leading
  "N×" stripped for the range (or it prints twice). Because both the chip and the tile go through
  `progSetCount`, `pw_daysets` can assert the chips' set counts SUM to the tile, which is a much
  stronger check than either number alone.
- **★ TWO TRUE NUMBERS THAT SHARE A NOUN READ AS ONE NUMBER CONTRADICTING ITSELF.** Mo, from his
  own screen: "it says Recovery 54% · Moderate, and under it Fully recovered from your last session
  — seems to contradict each other." Neither number was wrong. The pill is `rec.recoveryScore` — a
  SYSTEMIC daily read (HRV 50% + resting HR 25% + sleep 25%); the line under it is
  `recoveryTimeHours()` — the training fatigue left from your LAST WORKOUT (`sessionDrain` vs
  elapsed). They answer different questions and can legitimately disagree: Tuesday's soreness is
  gone while today's short sleep and below-baseline HRV still say take it easy. But both printed the
  word "recover", stacked two lines apart, so they read as one claim at war with itself. Fixed as
  COPY, not maths — the pill says **Readiness**, the line says **fatigue** ("No leftover fatigue from
  your last session" / "~Nh until your last session clears"), and the driver caption under the tiles
  stopped saying "you're recovered" too. **The general rule: before shipping two metrics on one
  screen, read them ALOUD in sequence.** Nothing in the battery can catch this — every number was
  correct, every test passed, and the bug existed only in the sentence the two of them formed
  together. **Mo's own call on the fix was to DELETE the second line, not reword it** — and he was
  right for a reason the rewording missed: it was a WORKOUT-scoped fact parked in the middle of a
  DAY-scoped card ("random spot"), so disambiguating the nouns fixed the contradiction and left the
  placement problem. `recoveryTimeHours` is still live and still covered by `sim_recoverytime`, with
  no UI caller; if that number returns it belongs on the workout surface. The pill kept the
  **Readiness** rename (its own verdicts are "Ready to push"/"Ready"/"Take it easy", and it is an
  HRV+sleep+RHR composite, not a countdown) — note it now shares the word with the muscle map's
  Readiness tab further down the same screen, which is the SAME question at two scopes (whole body
  vs per muscle) rather than two questions sharing a noun, so it reads as a family, not a clash.
  **Then Mo cut the score pill too — "one is enough" — and the card got BETTER, not thinner.** The
  screen already carried Body Battery and Training Load as headline composites, and the muscle map
  card's own heading is literally TRAINING READINESS, so a third score restated in a pill under it
  was the redundancy. What survives is what the number was only ever SUMMARISING: the three drivers
  (HRV, resting pulse, sleep), each against your own baseline, which unlike a percentage tell you
  WHICH input is off. `recoveryScore` is still computed — it gates the block, colours the muscle map
  and feeds Body Battery's morning charge — it is simply no longer printed; `recoveryVerdict` and
  `recoveryTimeHours` now both have no UI caller and stay covered by their sims. **The general
  lesson: a composite score earns its place only when the reader can't get the same answer from the
  drivers sitting right under it.**
- **★ A ZERO IS DATA, AND THE MUSCLE MAP PAINTED IT AS ABSENCE.** Mo: "if the muscle is not colored
  it kinda blends in." `_heatColor(t<=0)` returned `C.isDark ? "#3f4049" : "#cdd1d8"` — **the exact
  `bodyCol` literal the silhouette is drawn with**, so a muscle you trained ZERO times rendered at
  **1.00:1** against the body behind it: byte-identical, separated only by a 0.5px seam. The map's
  whole job is "what did I miss", the list directly under it names the zeros ("Back 0, Biceps 0"),
  and the picture was the one place they were invisible. An empty muscle now sits one step off the
  body (`#525460` / `#b0b6c1`, 1.37:1 dark / 1.33:1 light) so the SHAPE reads as a region with
  nothing in it, while staying quiet enough that the volt-filled muscles still own the map.
  Deliberately NOT tinted toward the volt ramp — a green-ish zero would imply some training
  happened. Strength mode's `bodyCol` return stays as-is: "no strength standard for this muscle" is
  genuinely absence of data, not a measured zero. **The Wrapped recap card's own copy of this map
  was already correct** (zero `#26262e` vs body `#34343e`, 1.22:1, going DARKER) — so this was one
  map's bug, not the pattern's, and worth checking the sibling before assuming a sweep. Sim:
  `pw_musclezero`, which needed two things to be honest: `data-muscle`/`data-body` hooks on the
  paths (the fills are computed, so there is nothing to assert without them) and a fixture with a
  REAL zero in it — a fixture that trains every group cannot see this bug at all. **A cold-context
  audit then found the guard itself shipped with two defects**: its history KEY was a hardcoded
  date-string while `weeklyMuscleVolume` windows on the KEY against `Date.now()`, so five days
  after it was written the session would age out of the window and the suite would go red with a
  message ("missing data hooks") pointing at exactly the wrong cause — the INVERSE of the
  `pw_datekey` rule (there a `Date.now()` fixture drifted over a fixed boundary; here a fixed
  fixture drifted over a `Date.now()` one; either way the fixture's dates and the code's clock must
  share a source). And two of its seven exercise names ("Triceps Pushdown", "Back Squat") were
  library-invisible near-misses — the documented demo-corpus class, reproduced inside a guard the
  same week that story was retold — silently making Quads a second untested zero. Resolve every
  fixture exercise through `getExEntry` before trusting a muscle fixture.
- **★ A FAILED SIGNUP TOLD THE USER THEIR ACCOUNT WAS CREATED, AND THE ONLY THING THAT COULD HAVE
  TOLD THEM OTHERWISE WAS THE ONE AUTH CALL MISSING ITS `res.ok` CHECK.** `profiles.username` is
  UNIQUE (raw AND `lower(username)`) and `handle_new_user` inserts it with no collision handling,
  so picking a taken handle raises 23505 INSIDE the trigger and aborts the whole `auth.users`
  insert (verified with a rolled-back probe against prod: `duplicate key … profiles_username_key`).
  GoTrue reports that as `{ code:500, error_code:"unexpected_failure", msg:"Database error saving
  new user" }` — **no `error` key** — and `sb.signUp` tested only `data.error`, never `res.ok`. So
  nothing threw: AuthScreen saw no `access_token`, took the email-confirmation branch, and showed
  **"Account created! Check your email to confirm, then sign in."** for an account that does not
  exist. No email ever arrives, every sign-in fails, and **there is no username availability check
  anywhere before submit**, so that false success was the user's only feedback. `signIn`, `recover`
  and `updatePassword` ALL check `res.ok` — signUp was the one that never got the guard, the same
  one-guard-didn't-get-copied shape as the sign-out key clearing. Fixed: check `res.ok ||
  data.error || data.error_code`, and map the opaque trigger failure to "That username is already
  taken" (safe to name it: username is the only unique constraint that trigger can violate).
  **Sim: `pw_signupguard`, which asserts BOTH directions** — a 500 must not claim success, and a
  200 must still authenticate, because the new guard sits directly on the signup happy path and
  breaking that would be worse than the bug. Red-proofed: 3 failures on the old code with the
  happy-path checks staying green. Probe lesson recorded twice over: **Playwright gives precedence
  to the MOST RECENTLY REGISTERED matching route**, so a catch-all `**/auth/v1/**` added last
  swallows the specific `/signup` stub — the first draft reported four app failures that were
  entirely its own (`signupCalled` was false, which is what gave it away).
- **★ A SIGNUP FOR AN ALREADY-REGISTERED EMAIL IS A FAKE 200, AND THE APP SAID "CHECK YOUR EMAIL"
  (Nov 23 2026, reported as "someone signed up and didn't get an email").** With confirmation on,
  GoTrue answers it with 200, a placeholder user whose `identities` is `[]`, and SENDS NOTHING (the
  auth log shows `user_repeated_signup`). AuthScreen saw no access_token, tried the password (wrong
  for the existing account), and showed "Account created! Check your email". `sb.signUp` now throws
  "An account with that email already exists" when there is no session and `identities` is empty; a
  genuinely new user always has one identity. Diagnose these from `auth_logs` `event_message`, not
  the flattened `log_attributes` — the action name only appears there. Guard: `pw_signupguard` §3,
  red-proofed (old code prints the false notice). Note this tells a caller the email exists — an
  accepted trade, since usernames are already public and the alternative is a dead end.
- **★ SIGNING IN BEFORE CONFIRMING SAID "INCORRECT PASSWORD", AND "EMAIL NOT CONFIRMED" IS SAFE TO
  SAY (Nov 23 2026, from Muse).** The username path's edge function folded every failure into
  `invalid_credentials`, so a new user was told their password was wrong; the email path showed
  GoTrue's bare "Email not confirmed" with nothing to do about it. **Measured with a throwaway
  unconfirmed account through the real `/auth/v1/token`: a WRONG password returns
  `invalid_credentials`, only the RIGHT one returns `email_not_confirmed`** — so naming it cannot be
  used to learn whether an email has an account. Both paths now throw `needsConfirm`, and the sign-in
  screen offers **Resend confirmation email** (`sb.resendConfirmation`: `/auth/v1/resend` for an
  email, `username-auth` action `resend` for a username — always answers ok, no enumeration).
  `username-auth` is v4; source committed with it. Guard: `pw_signupguard` §4, red-proofed.
- **★ MUSE'S DESKTOP PASS (Nov 23 2026): FOUR REAL, THREE NOT.** Guard: `pw_musefixes` (14 checks,
  red-proofed at 7 failures). Real: (1) **a guest program with a short `uid()` id 22P02'd on
  `programs.id` (uuid)** — "1 item didn't transfer", and the next refresh deleted the program. Seen in
  the Postgres log, not inferred. Migration now re-mints non-uuid program ids, repoints
  `activeProgramId`, and writes both to the local store. (2) **a migrated workout was stamped noon
  TODAY** — in the future before noon — so its profile card read "-40306s". Uses `sess.finishedAt`,
  capped at now; `timeAgo` also clamps at 0. (3) **the weekly card counts training DAYS and said
  "workouts"**, so two sessions in a day read "1/3 workouts" beside Friends Activity's "2 sessions".
  Caption is "days" now. (4) **the home feed paged the newest posts from EVERYONE then hid strangers**
  — since Explore that can be a whole page of nothing, so "Load older posts" looked dead. `loadFeed`
  now fetches your accepted follows first and filters with `user_id=in.(…)` (falls back to the
  unfiltered page if the lookup fails or you follow >150). Also: the pad shows last time's value
  greyed instead of "—". NOT bugs: Change photo opens the picker signed-in AND as a guest (driven,
  file picked, avatar updated) — Muse's browser automation likely cannot work an OS file dialog;
  physical-keyboard typing into the set pad is desktop-only; a guest workout never appears in the
  FEED by design (unposted workouts live on History and your own profile). The full-screen rest timer
  after every set is a PRODUCT call, left for Mo.
- **★ AUDIT OF THE MUSE FIXES (Nov 23): two more.** History printed a cardio set (30 min, 5 mi) as
  "30×5 lbs" — `historySetsSummary` now takes a `cardio` flag (Cardio/Yoga muscle) and reads
  minutes + distance, parseFloat for fractional km (`sim_historysets` [cardio], red-proofed). And
  the feed's follow-filter was re-decided on a LATER page whenever page 0's lookup had failed, which
  switched the query mid-pagination; it is decided on page 0 only now. Known and left: the
  username-path "Resend confirmation" can be called for any username, spending the shared 30/hour
  email budget — same class as `/recover`, and captcha is the real fix.
- **★ HISTORY'S EXERCISE LINE INVENTED STRAIGHT SETS.** It printed `count × firstSet.reps · topWeight`,
  so 185×8, 155×10 drop, 185×6 read "3 × 8 reps · 185 lbs". `historySetsSummary` (engine/workout.js)
  keeps the compact form only when every set is identical and otherwise lists the sets as performed
  (capped at 4, "+N"). Guard: `sim_historysets`, red-proofed at 7 failures.
- **★ `Prefer: resolution=merge-duplicates` WITHOUT `?on_conflict=` RESOLVES AGAINST THE PRIMARY
  KEY — WHICH A FRESH INSERT NEVER HITS — SO EVERY "UPSERT" ON A SECONDARY UNIQUE KEY WAS AN
  INSERT THAT 23505'D.** Found by a routine logs sweep, not a report: **1,650 identical Postgres
  errors in 24 hours**, bursts of exactly ~50, all `duplicate key … personal_records_user_id_
  exercise_name_key`. All six `personal_records` POST sites sent merge-duplicates with no conflict
  target, so PostgREST emitted `ON CONFLICT ("id")` while the real unique key is
  `(user_id, exercise_name)`. Consequences: a PR's FIRST insert worked, **every later improvement
  failed** — server PRs frozen at their first value for every user (this is also the real mechanism
  behind the stale `120 vs 135` row the t-bar fix stumbled over), the leaderboard reading frozen
  numbers — and `loadUserData`'s self-heal re-sent the same ~50 corrections on every foreground,
  forever, because the write it heals with was the write that fails. Fix: name the target
  (`personal_records?on_conflict=user_id,exercise_name`) at all six sites; each device then heals
  its own rows on the next foreground, so no server-side backfill was needed. **The guard had a
  hole exactly where the bug was**: `pw_journey`'s stub blindly `push`ed PR rows (the documented
  a-stub-that-accepts-anything class), so it now models the unique constraint — 409 with code
  23505 on a duplicate whose URL lacks the target, merge when it names it — and a new section 6
  corrupts the server row downward and asserts the relaunch self-heal actually heals it (red on
  the pre-fix client, naming the bare URL). **Red-proofing that section exposed a second, older
  hole: the journey had been finishing ZERO-set workouts all along** — its "tick the done control"
  clicked `btns[last]`, which is the + weight stepper, and checks 7-12 stayed green because an
  empty workout still upserts a row. The fixture now sets real weight (fresh-query clicks — a
  stepper reference goes stale after the first click's re-render), real reps via the NumberPad
  (`[data-set-field="reps"]` — the visible "0" is a placeholder SPAN, so leaf-div text hunting
  fails), and ticks the row's only empty-text button. Rule: when a flow check passes, ask what the
  server would hold if the flow had silently done NOTHING — an empty workout row satisfied
  "workout reached the server" for weeks.
- **A WATCH THAT HASN'T SYNCED YET NEEDS A SECOND CHANCE.** Mo: "avg and peak heart rate hasn't
  showing in my last 2 workouts." The History card already renders both correctly
  (`♥ {avg} avg · {peak} peak` — not a rendering bug, easy to miss because "peak" only appears in
  that one line and grepping for it with a truncated view can make it look like it never renders
  anywhere). The write side was the bug: `readWorkoutHeartRate` fires ONCE, at the exact moment
  Finish is tapped, and needs >=3 HealthKit samples or it returns null — permanently, nothing
  re-checks. Apple Watch -> iPhone HealthKit sync is not instant, so a watch that finished recording
  seconds before Finish commonly hasn't synced to the phone's store yet; the read comes back empty
  for exactly the sessions you'd expect — the most RECENT ones, whose sync hadn't caught up by read
  time. `attachWorkoutHr()` (dependency-injected, exported for the sim harness) retries once,
  ~90s later, re-querying up to THAT moment — but that only helps a workout finished AFTER the fix
  shipped. Mo asked the natural follow-up: "was that supposed to show in my last 2 workouts now or
  just future ones?" Honest answer without more work: future only. **`backfillMissingHr(appHistory,
  …)` closes that gap** — it runs on every `loadUserData` (boot + foreground, same hook the
  persistence sweep uses), scans recent history for a session with no `hrSummary`, reconstructs its
  start time as `finishedAt - duration*1000` (workout_history has no separate start-timestamp
  column), and retries it through the same `attachWorkoutHr`. Windowed to the last 24h — a session
  than old either genuinely never synced (nothing to backfill) or its watch data has likely aged out
  of HealthKit's readable window anyway, and retrying forever would mean a HealthKit read on every
  foreground for the lifetime of the account. Known remaining gap, same shape as before: if the app
  is killed before `attachWorkoutHr`'s own 90s retry fires AND the next foreground happens more than
  24h later, that one session is never recovered — closing that fully needs a persisted "still
  missing HR" queue that survives past the 24h window, a larger change. Sim: `sim_hrretry`
  (checks 7-10 cover the backfill: a recent miss gets caught, an already-filled session is left
  alone with no redundant HealthKit read, and a >24h-old miss is not retried).
- **FOUR SURFACES REPORTED HEART RATE AND ONLY ONE PRINTED BOTH HALVES OF IT.** Mo: "in
  profile/home it only shows the avg (should show both on top of each other maybe in smaller text
  in the same area)." History's session card was the single place printing `♥ 142 avg · 171 peak`;
  the workout post card (which is the FEED **and** your own profile — same `PostCard`, and
  `profileHistoryItems` carries `hrSummary` through `postWorkoutPayload`), the group-share picker
  row and the new-post picker row all rendered the avg and silently dropped `peak`. Same shape as
  the volume/set-count/PR-badge duplications: N copies of one fact, and the copies drift. There are
  two definitions now and no inline third — **`HrStat`** (the stacked tile: avg on top, peak under
  it smaller and dimmer, each carrying its own word so neither can be read as the other, ♥ inline
  instead of a caption row so the tile stays the same two lines tall as the TIME and VOL tiles
  beside it) and **`hrInline`** (the run-on ` · ♥ N avg · N peak` for rows that already read
  "12m · 5 sets · 3,850 lbs"). Sim: `pw_hrdisplay` — and note check 6, which asserts the two
  numbers share an ancestor under 24 characters wide: a plain "does the page contain 171" passes
  even if peak renders in an unrelated corner, and the first cut of that check used a 40-char
  bound that the whole TIME/VOL/HR row satisfied.
- **A SHARED CARD IS A FROZEN SNAPSHOT, SO ANYTHING THAT ARRIVES LATE HAS TO BE PUSHED INTO IT.**
  Mo asked whether heart rate was "supposed to" be on the feed. It was, and the render was fine —
  but a post's `workout` jsonb is written once at share time, and HR routinely arrives AFTER that
  (the 90s retry, or `backfillMissingHr` on the next foreground), so the shared card kept the empty
  snapshot forever. **What made it hard to see: ProfileScreen already papered over half of it** —
  `ownPosts` re-attaches `hrSummary` from local history at render time for `isMe`, so your own
  profile looked correct while every other viewer's feed showed nothing for the same workout. A
  render-time patch with no server write is the same family as the bare-`setStore` rule above, and
  it hid the bug rather than fixing it. `patchSharedCardHr(sid, hr, tok, sb)` now reads the card
  back (PostgREST has no partial jsonb PATCH), merges, and writes both `posts` and `group_posts`,
  keyed on `client_id` — the session id, the same key the finish path upserts on, so it can't touch
  another user's row or a non-workout post. It skips a card that already carries HR, or every
  foreground would churn the row for no change.
  **★ COSMETIC BOOKKEEPING MUST NEVER BE ABLE TO FAIL THE THING IT IS BOOKKEEPING FOR.** The first
  cut called this from inside `attachWorkoutHr`'s success handler with only a `.catch()` on the
  promise — so a SYNCHRONOUS throw (an `sb` without `query`, a bad row shape) escaped into
  `attachWorkoutHr`'s own catch, which treats any failure as "the HealthKit read failed": it queued
  a pointless retry and finally resolved **null for a session whose heart rate it had already found
  and written to both the store and `workout_history`**. `sim_hrretry` check 2 caught it because
  that sim's `sb` stub deliberately has no `query`. Wrapped in a real `try/catch` now, and the
  stub is left query-less on purpose so checks 1-5 keep testing the guard.
- **★ A READ WINDOW THAT DEFAULTS TO `Date.now()` IS A TIME BOMB IN ANY DEFERRED CALLER.**
  `attachWorkoutHr` was written for the finish path, where "read HR from workout start to now" is
  correct because the workout just ended. `backfillMissingHr` then reused it for sessions up to 24h
  old — and the end stayed `Date.now()`. Measured against the real bundle: a 1-hour session read at
  20:00 queried an **11-hour** window and attached `{avg:81, peak:140}`, i.e. roughly the whole
  DAY's heart rate written onto that workout. It looks plausible, so nobody would report it, and it
  is **permanent** — the backfill skips anything that already has an `hrSummary`. It fired on every
  boot and every foreground, for exactly the users the feature was built for. `endMs` is an explicit
  parameter now and the backfill passes `sess.finishedAt`. **The sim could not see it because its
  HealthKit stub ignored `opts.startDate`/`endDate` entirely** — checks 16-18 record the window the
  app actually asks for and pin its span to the session's duration. When a helper grows a second
  caller, re-read every default it has: the default was right for caller one and silently wrong for
  caller two.
- **TWO MECHANISMS THAT EACH COVER "THE OTHER CASE" CAN BOTH MISS THE COMMON ONE.**
  `patchSharedCardHr` was added so HR arriving AFTER a share reaches the card. But on the normal
  finish path the HealthKit read usually SUCCEEDS immediately — so it ran while the post did not yet
  exist (you share from the summary sheet seconds or minutes later) and matched zero rows, while the
  share payload itself was frozen at finish with no `hrSummary` in it. Net effect: for every workout
  where the watch HAD synced, History showed the heart rate and the feed card never would — the
  exact symptom the work was meant to fix, still live after it shipped. `withHr(shareData)` merges
  the stored HR at SHARE time (component-scope, reading `storeRef`, because the sheet's buttons fire
  on a much later render); `patchSharedCardHr` still covers HR that lands afterwards. The two are
  complements and neither alone is enough. `sim_hrretry` checks 11-15 passed throughout because the
  fixture pre-created the shared post — it modelled the retry ordering, not the real finish ordering.
  Related, found in the same pass: `loadFeed`'s `sameFeed` bail compared id/caption/image/kudos/
  comments but NOT the workout payload, so a client already holding the post would discard the
  refreshed copy and keep rendering the HR-less card.
- **A COLOUR PASSED AS A PROP IS INVISIBLE TO A CHECK THAT SCANS STYLE OBJECTS.** `sim_accentbutton`
  greps `background:C.accent` and then reads the enclosing `{{ … }}`. NumberPad's **Next** key — the
  button pressed after every set — passed `bg={C.accent} color={C.onPrimary}`, the documented
  mismatched pair, **3.09:1 on the light theme**, and the check reported the file clean for months.
  Related, same audit: the avatar-edit badge's fix shipped **inert**, because `Icon` takes
  `color = "currentColor"` and the call site kept an explicit `color={C.onPrimary}` that overrode the
  corrected ink on the wrapper — and the check counted that site as fixed. Checks 3 and 4 cover the
  prop form and the overriding-Icon form now. **When a standing check says an area is clean, confirm
  it can actually SEE the shape you just wrote.**
- **`max-height` CLIPS FROM THE BOTTOM, SO A FADED HEADER'S SURVIVING STRIP IS ITS TOP ROW.** The
  workout header's content fades out by ~59% collapsed while `max-height` still shows ~41% of it —
  and that surviving band is Discard, the timer and Finish, fully transparent and still
  hit-testable mid-scroll. `pointerEvents` is gated on the same opacity value that drives the fade,
  so the two can never disagree about when the header stops being visible.
  **Superseded, caught by a cold-context audit (Aug 20):** the header content now also translates
  upward by what the wrapper loses (`translateY(-c * H)`, added for the sliced-glyph fix below), so
  the cut moved to the TOP edge — the surviving strip on a partial collapse is now the BOTTOM row
  (Progress + tools), and Discard/timer/Finish are the FIRST things to go, the opposite of what this
  entry says. The `pointerEvents` gate described above is now redundant (`overflow:hidden` on the
  wrapper already stops hit-testing on anything past the clip) but harmless, so it was left in place
  rather than pulled out for its own sake. Left the original text above rather than rewriting it —
  it's what motivated the translate fix and the reasoning still holds, just for the opposite edge.
- **A HEADER THAT "SNAPS" ON A THRESHOLD IS NOT THE SAME THING AS ONE THAT TRACKS THE GESTURE.**
  The first cut of hide-on-scroll-down/reveal-on-scroll-up was a boolean + `transition:max-height`
  — collapsed or open, animated between the two on a fixed clock once a scroll-distance threshold
  was crossed. Mo: "it just snaps up and down, I wanted it to move up or down slowly with the
  swipe." That is a different mechanism, not a tuning knob on the first one: the header now tracks
  scroll CONTINUOUSLY, the same ref-driven pattern as every other gesture in this file (see the
  gesture-perf note below) applied to a scroll listener instead of a drag — a `collapseRef` (0..1)
  is nudged by the scroll delta on every `onScroll` and written straight to the wrapper's
  `max-height`, no CSS transition at all, floored so scrolling back near the top always reopens it
  regardless of the last motion's direction. **The header is a flex sibling ABOVE the scroller, not
  layered over it**, so `max-height` on the wrapper (not `transform` on the header) is what actually
  grows the scroller to reclaim the space.
  **"It bugs when I get to the end of the workout page" was iOS rubber-band overscroll.** Past the
  true scrollable range, `scrollTop` keeps firing scroll events but its value bounces past the max
  and back with no further gesture available to correct it (you're already at the end) — the old
  boolean version could latch fully hidden on a spurious bounce delta and have no recovery path.
  Fixed by clamping `scrollTop` to `[0, maxScroll]` before computing any delta. Sim: `pw_hideheader`
  drives a real scroll sequence and specifically simulates a rubber-band bounce at the list's end,
  then confirms a real scroll-up still reopens it. **Test-writing trap in the same file, worth
  remembering**: the first draft computed `maxScroll` ONCE near the top of the test and reused it —
  but the scroller is `flex:1` against the header wrapper, so its `clientHeight` GROWS as the
  header's `max-height` shrinks toward 0, meaning the real max scroll SHRINKS as the header
  collapses. The stale, larger value sent later `scrollTop` targets past the browser's actual
  current ceiling, which silently clamped them — failing the recovery check for a reason that had
  nothing to do with the app. Re-measure the live max immediately before using it, don't reuse a
  value from before any state change happened.
- **★ THE FIX FOR "IT RESTS ON A SLICED GLYPH" IS TO CHANGE WHAT THE CLIP LOOKS LIKE, NOT TO SNAP
  IT TO AN END.** Three rounds on the same header, and rounds two and three contradicted each other
  — worth reading as a pair. Round two, from Mo's screen recording: the header tracked the scroll
  correctly and still looked broken, because a `max-height` clip stopping wherever the finger
  stopped parks the cut line ANYWHERE, and his video sits for over a second on the timer with the
  bottom half of the digits sliced off. The fix shipped was a settle — a 140ms idle timer animating
  `collapseRef` to 0 or 1. **Mo, immediately: "if touch scroll up or down it just springs up and
  down."** Of course it did: snapping to an endpoint when the finger lifts IS a spring, however
  short the curve, and it fires on every small scroll in either direction. The settle is gone and
  is not coming back — this header is driven from the scroll position, never toward an endpoint.
  **Round four, and the distinction that matters: A SPEED LIMIT IS NOT A SPRING.** With the settle
  gone Mo still reported "I feel like it sometimes still springs too fast", and *sometimes* was the
  tell — nothing was animating it, so the speed was coming straight from the scroller. iOS momentum
  delivers hundreds of pixels in a handful of frames, so a flick crossed the whole `COLLAPSE_PX`
  range almost instantly while a slow drag felt right. The scroll handler now only moves a TARGET;
  a `requestAnimationFrame` follower walks the header toward it at no more than 1/`MIN_TRAVEL_MS`
  (340ms) of the range per millisecond. This never changes WHERE the header ends up, only how fast
  it may get there — a slow drag never reaches the cap, so the 1:1 tracking he liked is untouched,
  and a flick is smoothed. The follower stops itself once it arrives (no permanent rAF loop) and is
  cancelled on unmount. **The distinction to hold on to: a settle invents a destination the gesture
  did not ask for; a rate limit only refuses to teleport to the one it did.** `pw_hideheader` 3b
  pins the resting position to the exact value the scroll asked for (`OPEN_H × (1 − 40/170)`), and
  7b/7c assert a 900px jump has NOT closed the header two frames later but HAS shortly after.
  What actually makes a half-collapsed rest state look deliberate instead of broken is two things
  about the clip itself: (1) the inner content **fades** ahead of the edge (`opacity = 1 - c*1.7`,
  gone by ~59% closed); and (2) it **translates upward** by exactly what the wrapper loses
  (`translateY(-c * H)`), which moves the cut to the TOP edge so the header travels away under the
  app's top bar rather than being sliced through the middle. Clipping from the bottom was the
  actual cause of the sliced timer, and translate is the one-line answer to it. Also load-bearing:
  `COLLAPSE_PX` 70 → 170, because "too fast" survived the switch to continuous tracking — at 70 an
  ordinary flick crosses the whole range in a few frames, so a mechanism that IS continuous still
  reads as a snap. **Distance is the knob that makes a scroll-driven thing feel gradual, not
  easing.**
  **A scroll handler that resizes its own scroller must subtract its own footprint.** Collapsing
  the header makes the scroller TALLER, so its max scroll SHRINKS, and near the bottom of the list
  the browser then clamps `scrollTop` down to the new max — arriving as a negative delta the finger
  never produced, which re-opens the header, which re-shrinks the scroller. This is the mechanism
  behind "it bugs when I get to the end of the workout page". Whatever part of a negative delta is
  explained by `maxScroll` having shrunk since the last event is ours, not the user's, and is
  removed before it moves anything (`lastMaxRef`). The settle briefly papered over this with a
  time-based `settlingUntil` guard; subtracting the actual footprint is the real fix and needs no
  timer.
  **And `maxHeight` must NOT be a React inline style** — `topBarHRef` is a ref, so a re-render
  after a re-measure would rewrite the attribute and snap the header open mid-gesture. The
  measuring effect owns the initial paint instead.
  **Once faded, gate `pointerEvents`.** The band still on screen is transparent but would otherwise
  stay hit-testable — a tap mid-scroll landing on an invisible Discard or Finish. Gate it on the
  same opacity value that drives the fade so the two can never disagree.
  **Test-writing trap, caught by red-proofing**: `pw_hideheader`'s settle check first used the
  existing loose `open()` predicate (`>80px`) and PASSED against a build with the settle deleted —
  the half-collapsed rest state it was written to catch measures **91.7px**, comfortably over 80.
  Predicates compare against the header's OWN measured open height (±2px) now. Exactly the
  `sim_sleepwindow` 07:00 trap: never let the value you expect coincide with the value the bug
  produces, and always confirm a new check goes red before believing it. That check has since been
  INVERTED — it now asserts a partial collapse STAYS partial — which is the clearest possible
  record that the settle was the wrong answer.
- **8PX AND 9PX FONT SIZES ARE RETIRED — 62 SITES SNAPPED UP TO 10.** Both sat below the 11px
  "undersized UI text" floor a design-tool detector flags: 17 at 8px, 45 at 9px, the app's smallest
  captions (stat-tile labels, section kickers like FRONT/BACK/TODAY, axis labels, badge text). All
  moved UP to 10 (`tiny`), never down, so nothing shrank or risked overflow — the same direction
  rule as the earlier half-pixel snap. `TYPE.micro` (9) stays defined as a token (renaming it would
  just relocate the "what was this" question) but no literal 8 or 9 remains; `sim_designscale`
  asserts it. Verified visually on the profile screen, the single densest cluster of the retired
  sizes — nothing wrapped or overflowed.
- **A "BUTTONS THAT ARE LIME" REPORT WAS A REAL, WIDESPREAD BUG CLASS, NOT ONE BUTTON.** Mo reported
  the New Post Share button reading as invisible light-gray-on-white after picking a photo — it was
  white text (`color:"#fff"`) hardcoded onto `background:C.primary`, which is near-WHITE on the dark
  theme: 1.10:1. Auditing every `background:C.accent` site found the same failure in two shapes
  across 16 more buttons/badges app-wide: (1) hardcoded `color:"#fff"` on the accent fill — 1.31:1
  dark, since accent (volt) is a LIGHT lime, not dark; and (2) `color:C.onPrimary` paired with
  `background:C.accent` — a MISMATCHED token pair, because `onPrimary`'s light value (white) was
  calibrated for the near-black `C.primary` fill, not for the lime `C.accent` fill, and measures
  3.09:1 there. Every BUTTON went neutral (`C.primary`/`C.onPrimary`, matching Save/Edit-toggle/
  Start-Workout); every non-button informational element that stays on the accent fill (the ONE REP
  MAX hero slab, avatar-initial fallbacks, small numbered badges, the story-viewer's no-photo
  fallback) uses `C.isDark ? C.onAccent : C.text` — onAccent's dark value already equals onPrimary's
  dark value, so this only changes the light theme. Standing check: `sim_accentbutton` — source-level,
  asserts no `background:C.accent` style object still hardcodes white or pairs the wrong token.
- **THE SHARE BUTTON'S DISABLED STATE HAD ITS OWN, WORSE VERSION OF THE SAME BUG.** Before a photo
  was picked, Share read hardcoded white on `C.divider` — 1.18:1 on the LIGHT theme, worse than the
  1.10:1 active-state bug beside it. Disabled controls are exempt from the AA floor, but there's no
  reason to leave one this bad when `C.sub` (4.17:1) was sitting right there and already meant
  "de-emphasised."
- **AN INHERITED COLOUR IS INVISIBLE TO THE DETECTOR TOO.** The impeccable detector reported ZERO
  contrast findings on the whole feed — and the avatar initial was **1.31:1** on the dark theme, the
  same near-white-on-volt pairing as the Save button. It set no `color` of its own, so it inherited
  `C.text`, and a static pass cannot resolve inheritance through an inline-styled tree. Light was
  fine (5.57:1) purely because what it inherits there is already dark ink. `Avatar` sets an explicit
  ink now. **A clean detector run on a screen is not evidence the screen is clean** — measure the
  computed pair for anything painted on an accent fill.
- **A HARDCODED SURFACE IS INVISIBLE TO `sim_a11y`.** That check tests every theme token against
  `C.bg` and `C.surface` — so a control painted on a literal like `#F1F5F9` is outside its reach no
  matter how bad the pairing is. The program day editor's set steppers were
  `background:isDark?"#222":"#F1F5F9"` with the accent as the glyph colour: **2.82:1 on light**,
  under both the 4.5:1 text floor and the 3:1 graphical floor, on the primary controls of that
  screen. Found by rendering the screen and measuring it, not by the token sweep. When auditing
  contrast, measure the SCREEN; the token check only covers colours that went through the tokens.
- **NEVER PUT WHITE TEXT ON THE VOLT ACCENT — IT IS 1.31:1.** Volt is a light colour; the pairing
  token is `C.onAccent` (dark ink), and for a filled CONTROL the answer is `C.primary`/`C.onPrimary`
  (neutral), because the lime pass reserved volt for PRs, progress, the muscle map and the streak.
  Two shipped as `background:C.accent` + a hardcoded `color:"#fff"`: the program editor's **Save**
  button and the day preview's active **Edit/Done** toggle — both primary actions, both essentially
  illegible on dark. 17.67:1 / 17.20:1 after. Grep for `color:"#fff"` next to an accent background
  before adding another.
- **A TRANSLUCENT WHITE VEIL ON A COLOURED BANNER DESTROYS THE CONTRAST IT LOOKS LIKE IT HELPS.**
  The day preview's three stat tiles were `rgba(255,255,255,0.15)` over the purple banner, which
  lightens it to `#9058f0` and drops the white tile text to 4.3:1 dark / 3.2:1 light — under AA, on
  the tiles carrying the numbers. White text on the bare banner was already 5.70:1; the veil was the
  whole problem. `rgba(0,0,0,0.18)` keeps the banner's colour and takes the same text to 7.59:1.
  Darken the veil, don't repaint the text.
- **Wrapped story frame:** `wrapStorySVG()` strips the card's own lowercase "seshd" watermark and
  adds a single bottom "SESHD" — don't re-add a watermark to card SVGs without checking it.
- Helpers: `posNum()` (input sanitize), `LBS_PER_KG` (=2.2046), `cvt()` (unit conversion), `EXERCISE_ALIASES` (dedup), `IS_DEV` (dev-only logging).
- **Number inputs use `type="text"` + `inputMode`, never `type="number"`** — `type="number"` triggers the iOS autofill pill. Keep it this way.
- **Touch/swipe:** React's synthetic touch listeners are passive (preventDefault is a no-op). The tab swipe relies on `touch-action: pan-y` on the root container. **Never swap the DOM structure mid-gesture** — that orphans the touch on iOS and freezes the drag (this broke the co-move twice). The current co-move uses a stable 3-panel track `[prev|current|next]` where the center (touched) node never unmounts.
- **Identical `setState` values are a silent no-op — never let one own a timer.** Setting state to
  the value React already committed makes it bail: the component doesn't re-render AND any
  `useEffect` keyed on that state does NOT re-run, so a timer the effect owns is never reset. This
  shipped twice: the tab slide-in held a bare `"left"`/`"right"`, so two switches the same way
  inside 320ms left the FIRST switch's timer to disarm the second animation part-way through. If a
  state value is a *signal that something happened* rather than a description of what something is,
  make it unique per occurrence — an object (`{ dir }`), or a counter (`b => b + 1`, the pattern
  `prBurst` already uses correctly). Same root cause as the ref-write trap in the gesture note
  below: both are `Object.is` bail-outs.
- **A CSS animation retriggers whenever `animation-name` goes `none` → a name.** So an animation
  driven by a *condition* rather than a one-shot event replays every time anything toggles that
  condition. The tab slide-in used `prevTab && swipeX === 0 && !swipeRelease && …`, all of which
  stay true at rest — a half-swipe that changed nothing flipped it off and back on, and the screen
  visibly slid in again. Drive animations from a one-shot signal that disarms itself. (Conditions
  that are *false* at rest, like `refreshing ? spin : none`, are fine.)
- **Auth tokens must never sit in `window.location`.** OAuth callbacks and password-recovery links
  land with `#access_token=…&refresh_token=…` in the FRAGMENT, and those two values ARE the
  account. `AUTH_CALLBACK` (module top of App.jsx) captures and `history.replaceState`s them away
  at module load, before any component mounts or any third-party script initialises; `init()` reads
  AUTH_CALLBACK, never `window.location.hash`. This matters because PostHog's automatic pageview
  reads `window.location.href` into `$current_url` on load — the old code cleared the fragment in a
  React effect AFTER an `await fetch`, so switching analytics on would have shipped a working
  account takeover to a third party for every password reset. Anything new that reads the URL at
  boot must not reintroduce a window where the fragment is observable. PostHog's init also carries
  `sanitize_properties` (strips fragments) and `disable_session_recording` (replay would film the
  password field) — keep both. Note the recovery link opens in SAFARI, not the app: the AASA file
  claims only `/u/*` and `/p/*`, and a reset link is `/#…`. That's fine and deliberate.
- **Never let the client resolve a username to an email.** Supabase auth keys on email, so username
  sign-in needs the lookup — it happens in the `username-auth` edge function with the service role,
  and `email_for_username` has EXECUTE revoked from public/anon/authenticated. Doing it client-side
  (the original design) meant anyone signed out could turn a public username into that person's real
  email and harvest the lot. Also: never verify a password in SQL to avoid the round trip — that
  creates an unthrottled credential-testing oracle. Go through `/auth/v1/token` so Supabase's own
  rate limiting applies, and return ONE generic error for both "no such user" and "wrong password".
- **The `public_profiles` SECURITY DEFINER view is DELIBERATE — do not "fix" the CRITICAL advisor
  warning.** Supabase's linter flags every SECURITY DEFINER view because the pattern *can* bypass
  RLS; here the bypass is the point. The base `profiles` table is owner-only (verified: a signed-in
  user reads exactly their own row, 0 other rows, 0 emails, 0 push tokens), and this view is the
  narrow window that lets people see each other at all — 13 safe columns, no email/push_token/
  body_log/age, plus its own `is_public = true OR auth.uid() IS NOT NULL` filter. Switching it to
  `security_invoker` blanks search, follower lists and feed avatars, and an RLS policy can't replace
  it because RLS is row-level, not column-level (allowing the row hands over the email too). The
  real hazard is the opposite one: if a sensitive column is ever added to `profiles`, don't add it
  to this view. It lists columns explicitly so nothing leaks automatically. `workout_notes` (added
  July 23 so session notes survive a reinstall) is the worked example: owner-only on `profiles`,
  deliberately NOT in the view, and still never written into the shared `workout_history` row.
- **Auth Redirect URLs must stay EMPTY with Site URL pinned to the prod domain** (verified July 30:
  Site URL `https://spotr-drab.vercel.app`, allow list empty). Supabase falls back to Site URL when a
  `redirect_to` doesn't match the allow list, so an empty list means every redirect — including an
  attacker's — lands on prod. Adding a wildcard entry here would open password-reset account
  takeover, since anyone can POST `/auth/v1/recover?redirect_to=…` with the public anon key.
- **Never forward a caller-supplied `redirect_to` into an auth email.** Anyone can call a public
  edge function, so an attacker can request a genuine password-reset email for someone else's
  account pointing at their own site — the victim clicks and the recovery token lands on the
  attacker's page. Pin it to an allowlist in the function; don't rely on the dashboard's Redirect
  URLs setting, which the code can't see.
- **"Private" means nothing without follow APPROVAL.** `follows` was insert-anyone, no status, and
  `posts`/`workout_history`/`personal_records` all grant access to any FOLLOWER — so a stranger who
  tapped Follow on a private account instantly read everything. Proven on live data: 0 workouts
  visible, tap Follow, 55 workouts + 53 PRs + 65 posts. `follows.status` is `pending|accepted` now;
  a BEFORE INSERT trigger sets it from `profile_is_public(following_id)` so the CLIENT CANNOT
  CHOOSE ITS OWN STATUS (it posts `accepted` and the DB stores `pending`), only the target may
  UPDATE it, and every content policy requires `status = 'accepted'`. Existing rows were
  grandfathered as accepted — those people already had access. Client-side: only accepted rows
  count as followers/following (counts must mean what RLS means), `store.pendingFollows` drives the
  "Requested" button, `store.followRequests` drives the accept/decline rows at the top of your own
  followers sheet. Sims: `sim_followreq` + role-sims. **Verify a blocked write by ROW COUNT, not by
  catching an exception** — an UPDATE the policy filters out changes 0 rows and raises nothing, so
  an exception-based check reports "ALLOWED" for something that was actually blocked.
- **DELETE on `follows` now allows the TARGET too** (`follower_id = auth.uid() OR following_id =
  auth.uid()`). It was follower-only, so "Remove follower" in the UI matched 0 rows and silently
  did nothing while the local list updated — it looked like it worked until the next refresh.
- **A "private" account has THREE layers and they must agree.** `posts`, `workout_history` and
  `personal_records` are all `owner OR profile_is_public(user_id) OR follower`; `public_profiles`
  additionally allows any signed-in caller so people stay findable in search. Net effect (and the
  intended model, same as a private Instagram account): signed out → can't find them, can't see
  posts; signed in → can find them, can't see posts; following → sees posts. `posts` was
  `USING (true)` and broke this for every private user, and the Settings toggle DEFAULTS TO OFF, so
  it applied to every new tester. If you add a table holding user content, copy that three-way
  policy — don't write `USING (true)`.
- **★ `comments` AND `kudos` HAD THE SAME `USING (true)` BUG AND NOBODY HAD CHECKED THEM (found in a
  full security audit, Aug 25 2026).** The three-way policy above was applied to `posts`/
  `workout_history`/`personal_records` but never to their two sibling engagement tables — both had a
  flat `SELECT USING (true)`, no join back to the post's own visibility, no `is_blocked_between`
  check. Proven live with `SET LOCAL ROLE anon` (no auth at all): 18 real comments readable,
  including text and user_id, with zero connection to whether the underlying post was public. A
  synthetic rolled-back-transaction test (flip a real user's `is_public` to false inside a
  transaction, insert a comment, check visibility, then `ROLLBACK` — never touches real data) proved
  the fix: anon → 0, a genuine non-follower stranger → 0, an accepted follower → 1, the owner → 1.
  Fixed via migration `fix_comments_kudos_privacy_leak`: both tables now join to `posts` and reuse
  the exact same three-way rule. **When copying a visibility policy to sibling tables, grep for
  EVERY table that references the same parent (`post_id` here), not just the one that prompted the
  fix** — engagement tables (comments, likes, reactions, anything hanging off a post) are exactly the
  kind of table that gets added later and quietly inherits the naive default.
- **★ SIGNING OUT LEFT THE ENTIRE LOCAL STORE ON THE DEVICE, AND THE NEXT ACCOUNT COULD INHERIT IT
  (found in the same audit).** `handleSignOut` already had a comment explaining it clears the
  session keys specifically because an in-progress workout used to survive sign-out on a shared
  phone — but the fix that comment describes was scoped too narrowly. It never touched `seshd_v1`
  (the whole store: full history, PRs, programs, body-log photos), `seshd_feed_cache`,
  `seshd_pending_workouts`, or `seshd_write_queue`. `setStore(loadStore())` right after sign-out just
  re-read that still-present store back into memory — so on a shared or handed-over phone, the next
  person tapping "Continue as guest" inherited the PREVIOUS account's entire local data under a
  nominally fresh guest session, and if they signed up, `migrateGuestData` uploaded every bit of it —
  programs, PRs, workout history — as belonging to THEM, permanently, via their own valid token (RLS
  can't stop this: the writer genuinely owns the row it's writing, it has no way to know the data
  describes someone else). `handleSignOut` now clears all four keys. **A second, independent gap
  covers the case where a session ends WITHOUT an explicit sign-out** (a token expiring, the app
  just staying on the auth screen): `loadUserData`'s `setStore` callback already gated `prs`/
  `prsE1rm`/`prsVolume`/`exerciseNotes`/`workoutNotes`/`barTypes`/`closeFriends`/`weeklyTarget` on
  `prev.currentUserId === currentUserId` before falling back to `prev`, but SEVEN more fields had the
  identical fallback shape with no guard at all: `bodyLog` (photos included), `prEvents`,
  `customExercises`, `onboardingAnswers`, `strengthSex`, `dismissedInsights`, `bodyType`, `age`. All
  seven now carry the same guard. **When one field in an object literal has a security-motivated
  guard and eight of its neighbors have the exact same fallback shape without it, that's not eight
  separate decisions — it's one guard that didn't get copied.** Grep the whole literal for the
  pattern, not just the field that prompted the fix.
- **A SHARE-CODE REDEMPTION RPC IS A BRUTE-FORCE ORACLE IF THE CODE SPACE IS SMALL AND NOTHING RATE-
  LIMITS IT.** `redeem_program_by_code`/`redeem_workout_code` are `SECURITY DEFINER`, callable by
  `anon`, and bypass RLS entirely by design (the whole feature is "look this up by a code you don't
  need an account to redeem"). `generateShareCode()` was already bumped from a 4-char suffix
  (32^4 ≈ 1M combinations — confirmed brute-forceable) to 6 chars (32^6 ≈ 1.07B) for exactly this
  reason. **Aug 28 2026: bumped again to 8 chars and both legacy codes rotated** (Mo's call).
  The argument for 8 is that exposure scales with SUCCESS, not time — the odds of hitting ANY live
  code are space ÷ codes-in-use, so at 100 guesses/sec a 6-char code is 51 days with 2 codes live
  but ~2.5 HOURS at a thousand shared programs and ~12 minutes at ten thousand; 8 makes those ~99
  and ~10 days. **8 is also the CEILING, not an arbitrary pick**: `PostCard`'s caption detector is
  `/(IGNITE-[A-Z0-9]{4,8}|WO-[A-Z0-9]{4,8})/i`, so a 10-char code would still redeem when typed
  while the "Import" chip silently stopped appearing on every shared post — widen that regex FIRST
  if this ever grows again. Rotation was safe because all 54 captions mentioning the live code were
  Mo's OWN (checked before acting: `distinct_authors_overall = 1`), so the same transaction
  rewrote them; `group_posts` went through the `set_config('request.jwt.claims',…)` author loop per
  the trigger. Verified by CALLING the real RPCs: new codes return 1 row, old return 0. Backup:
  `sharecode_rotation_backup_20260828`. **Still open and NOT fixed by length: the redeem RPCs have
  no rate limiting** — PostgREST function calls bypass Supabase Auth's throttling entirely, so
  length only raises the cost of guessing. **CLOSED Aug 28 2026 — the RPCs are rate-limited inside
  the function**, since PostgREST calls bypass Supabase Auth's throttling entirely: 10 failed
  attempts per minute and 60 per hour, keyed on `auth.uid()` when signed in and otherwise the
  client IP. **Counts FAILURES only** — a successful redeem is legitimate use and must never count
  against you. Three things were measured rather than assumed. (1) **The caller IS identifiable**:
  a direct SQL connection sees no `request.headers` at all, so this was verified through the REAL
  path (a disposable probe function called via `net.http_post` → PostgREST), which showed
  `cf-connecting-ip` and `x-forwarded-for` both populated. Prefer `cf-connecting-ip`: Cloudflare
  SETS it and overwrites any client value, whereas a caller can forge an `x-forwarded-for` prefix
  to evade a limit. (2) **A naive counter is not a limit under concurrency** — firing 15 concurrent
  guesses let TWELVE through a limit of 10, because each call read the count before the others
  committed. `pg_advisory_xact_lock(hashtext('redeem:'||actor))` serializes per actor (two
  different callers never contend, so only the traffic you want to slow down queues); re-measured
  at exactly 10 through / 10 refused out of 20. (3) The ledger table `code_redeem_failures` has RLS
  on with NO policy and EXECUTE revoked from the helpers — clients can never read it, which matters
  because it holds IPs; the SECURITY DEFINER functions bypass RLS legitimately. Old rows are
  deleted opportunistically on each call so it cannot grow unbounded. Client-side, `sb.rpc` already
  threw with the server's message and the catch was discarding it; the refusal now surfaces as
  "Too many invalid codes — wait a minute and try again" while an ordinary wrong code still says
  "Code not found". Sim: `pw_redeemlimit` (both branches; red-proofed by restoring the discard).
  **★ AND A COLD-CONTEXT AUDIT FOUND THE COUPLING THAT MADE SHARING SPEND THE OWNER'S OWN BUDGET.**
  Minting a share code used to look the new code up first, "to check for a collision" — a lookup
  that by definition MISSES, so it recorded a failed attempt against the SHARER's bucket. Minting
  ten codes in a minute locked the owner out of redeeming anything and filled the abuse ledger with
  legitimate owner activity. **The fix was a deletion**: both columns are ALREADY UNIQUE in the DB
  (`programs_share_code_key`, `workout_codes_pkey`), so the constraint was always the real guard and
  a pre-check could never do better. `mintShareCode(prefix, write)` writes and retries only on 23505
  (a ~1e-8 event at 31^8), and any other error propagates so a genuine failure still surfaces
  instead of being retried five times. Three call sites converted. Sim: `pw_sharecode` — whose first
  version PASSED VACUOUSLY because the program never rendered (seeded into localStorage only, and
  `loadUserData` replaces `programs` wholesale from the server), so "zero redeem calls" was true
  only because nothing had happened; seed through the STUB. Red-proofed by restoring the pre-check:
  the other three checks stay green and only the budget check fails, naming the cause.
  **What that audit VERIFIED rather than assumed, worth keeping:** RLS on `programs`/`workout_codes`
  restricts SELECT to your own rows (proven by ROW COUNT — a signed-in stranger sees 0), so the RPC
  really is the only path to a foreign code and the limit is load-bearing rather than decoration;
  a spoofed `cf-connecting-ip` is **403'd by Cloudflare at the edge** and never reaches the app,
  while a spoofed `x-forwarded-for` reaches it and the function still records the TRUE IP; the three
  helpers are DENIED to anon and authenticated under `SET LOCAL ROLE`; a successful redeem records
  zero failures (both functions); and the sql→plpgsql rewrite kept both return signatures
  byte-identical. Residual, not actionable today: the whole IP-keying rests on Supabase continuing
  to front `*.supabase.co` with Cloudflare — if a direct-to-origin path ever existed, every anon
  caller would collapse into the shared `unknown` bucket.
- **Storage buckets need a size limit AND a MIME allowlist.** `images` is publicly readable and had
  neither, so a signed-in user could upload arbitrary files of unbounded size served from the project
  domain (free file hosting, uncapped bill, SVG/HTML carrying script). All three buckets are now
  capped with an image-only allowlist; SVG is excluded on purpose.
- **WHICH BUCKET AN IMAGE GOES TO IS DECIDED BY THE AUDIENCE, NOT BY THE UPLOADER.** `handleNewPost`
  ran the public-`images` upload unconditionally and wrote that public URL into `group_posts` too.
  It was inert only because nothing could send `imageData` and `groupIds` together — the moment the
  finish sheet could attach a photo, a share the user marked GROUPS ONLY would have landed at a
  permanent world-readable URL. Rules now: `wantsPublicImage = postData.groupOnly !== true` gates
  the public upload entirely, and each group copy calls `uploadGroupImage(dataUrl, tok, gid)` and
  stores the bare private PATH (one object per group, because the storage RLS policy scopes on the
  `{groupId}/` folder). Never reuse a public URL for a members-only surface. Sim: `pw_pumppic`.
- **A REFRESHED TOKEN MUST REACH THE WRITES THAT FOLLOW IT.** `handleNewPost` took `tok` as a
  `const`, and its refresh-once retry updated `tokenRef`, `saveSession` and `setSession` — but not
  `tok`, which drives every subsequent write. So an expired token produced: upload 401 → refresh →
  upload SUCCEEDS (the photo is now permanently in the public bucket) → every group upload, group
  insert and the feed insert 401 on the dead token → the outer catch says "Couldn't save post".
  Net result: an **orphaned world-readable image object with no post row anywhere**, which the user
  can neither see nor delete — nothing in the app ever issues a storage DELETE. It is `let` now,
  reassigned inside a shared `refreshTokenOnce()` that both the public and the per-group uploads
  use (the groups-only path had no retry at all, so an expired token silently posted the caption
  with no photo and said nothing).
- **DELETING A POST NOW DELETES ITS PHOTO — until Aug 16 nothing in the app ever issued a storage
  DELETE at all**, so every removed post (photo posts, workout posts, group posts, the "undo
  finish & edit" cascade) left its image sitting in the bucket forever, public or private,
  unreachable through the UI. Two helpers now do this: `deletePublicImage(url, token)` for the
  public `images` bucket (parses the path out of the stored URL) and `deleteGroupImage(path,
  token)` for the private `group-images` bucket (the stored value there is already a bare path).
  Both are fire-and-forget — the Postgres row is the source of truth for "does this post exist",
  so a failed cleanup just leaves an orphaned object rather than blocking or reverting a deletion
  the user already asked for. Wired into all three delete sites: `handleDelete` (feed post),
  `GroupDetail`'s own delete-post flow (grabs `image_url` from the in-memory row BEFORE the row is
  filtered out — it exists nowhere else), and the "undo finish & edit" cascade, which deletes group
  copies by `client_id` FILTER rather than by id, so it does one extra GET for the image paths
  before the delete removes the rows they live on. Sim: `pw_postimgdelete`.
- **DESTROY THE ROW FIRST, THE OBJECT SECOND — AND ONLY IF THE ROW ACTUALLY DIED.** The first cut
  of the storage cleanup got this backwards in the "undo finish & edit" cascade: it fired
  `deleteGroupImage` for every path and THEN issued the row delete with `.catch(() => {})`. A 403,
  a 5xx or `sb.query`'s 20s timeout therefore left the group post alive on the server pointing at
  an object that no longer existed — every member saw a permanently broken image, and the poster
  could not repair or remove it because the session was already gone from their own History. The
  feed leg had the same shape (`.catch(e => devError(...))` then delete the image regardless).
  **A bare `fetch` RESOLVES on 4xx/5xx**, so `GroupDetail`'s delete needed an explicit `res.ok`
  check for the same reason — without it a 403 ran the whole success path: image destroyed, row
  dropped from local state, and a "Post deleted" toast for a post still sitting on the server
  (the "never toast success from the optimistic path" rule, violated by an un-checked `fetch`).
  `handleDelete` was the one site that had it right from the start, because `sb.query` throws.
  Sections 6-9 of `pw_postimgdelete` drive a REJECTED delete and assert the image survives, the
  post stays on screen, and the user is told it failed.
- **A SIGNED URL EXPIRES; A CACHE KEYED ONLY ON PRESENCE DOES NOT.** `GroupDetail` signed each
  private group image once and cached it forever for the component's lifetime, and the sign effect
  skipped anything already in the map — so a group left open for over an hour showed broken images
  and could never re-sign, because the dead entry was still a cache HIT. Entries are `{url, exp}`
  now, renewed at 5 minutes' margin, with a 5-minute tick so an expiry that passes while nobody
  touches the feed still gets noticed.
- **A POST'S MEDIA IS GATED ON THE MEDIA, NOT ON `post.type`.** PostCard rendered images only when
  `type === "photo" || type === "form_check"`, so a workout post could carry a real `image_url` and
  show nothing. It is gated on `post.imageData` now; the grey "image didn't load" placeholder stays
  type-gated, or a photoless workout post would render an empty square. When a new post shape gains
  media, check the RENDER gate as well as the write.
- **TWO set shapes exist and they are not interchangeable.** A LIVE session set is
  `{weight, reps, done, type}` (strings, needs the warmup/done filter); `getLastExerciseSession()`
  hands back already-filtered `{w, r}` NUMBER pairs. Running the live-shape filter over `{w,r}`
  pairs silently yields zero sets, so "no previous data" — which the finish summary rendered as
  "first time" on lifts done for years. `topSet()` takes live sets, `bestPair()` takes `{w,r}`.
  Caught by `sim_wins`; it would have shipped invisible otherwise.
- **`getLastExerciseSession()` returns RAW numbers in the PREVIOUS session's unit** — that's why it
  hands back `.unit` alongside `.sets`. Every caller must `cvt(s.w, last.unit, unit)`;
  `suggestNextSet` does. `sessionWins` didn't, and comparing raw numbers across a unit switch both
  invents wins and hides real ones: 100kg last time vs 225lbs today reported "+125", a *lighter*
  200lbs session reported "+100", and a genuine PR logged in kg against lbs history reported
  nothing at all. A session's `unit` is stamped per session precisely because it can change.
  Sim: the units block in `sim_wins`.
- **Moving a control into a conditional menu: check the condition where that control matters MOST.**
  The live workout's remove-exercise `×` moved into the `···` overflow menu, whose trigger was
  gated on `ex.name`. But Quick Start seeds an exercise with `name:""` and "+ Add Exercise" appends
  more — so the blank rows, the ones you most need to delete, were the exact rows with no way to
  delete them, and cancelling the whole workout was the only escape. Gate the ITEMS that need the
  data ("How to do it" needs a name), never the door. Sim: `pw_addex`-style probe in
  `build/pw_audit.mjs`.
- **Estimated 1RM has ONE definition: `epley1RM(weight, reps, cap)`.** Epley (`w × (1 + reps/30)`)
  estimates a max from a MULTI-rep set; at one rep there's nothing to estimate — the weight lifted
  IS the max — but the raw formula multiplies by 31/30 and adds 3.3%, so `225 × 1` reported **233**
  (Mo caught it in the calculator). The formula was inlined in SEVEN places and every one was
  wrong, so the calculator and the Est-1RM PR badge could disagree about the same set. `cap` clamps
  reps BEFORE the estimate: PR/trend callers pass 12 (Epley overstates badly past ~12 — a 20-rep
  burnout set would mint a fake PR), the user-facing calculator passes nothing, because it must not
  silently substitute a rep count the user didn't type. Sim: `sim_1rm`. Note `prsE1rm` in the local
  store keeps the MAX of history-derived and previously-stored values, so an e1RM PR banked from a
  1-rep set before this fix stays 3.3% high until it's genuinely beaten.
- **A shared workout card has ONE builder: `postWorkoutPayload()`.** The post's `workout` payload was
  built in FIVE places — the write at finish, the local post rebuild after an edit, the server feed
  post rebuild, the server group-post rebuild, and the history→feed item — and four of the five
  counted WARMUPS into `volume` and listed them on the card, while History/Profile/the finish
  summary use `sessionVolume()` and exclude them. The write at finish was correct, so the reachable
  damage was the EDIT path: editing a previously-shared workout re-inflated a card that had been
  written correctly. Confirmed on live data — exactly ONE real card (momo, "Push B · Shoulders/Arms",
  2026-06-12: 12,465 shown vs 11,765 working, ~6%); the rest match their history row. **Scope the
  blast radius before reporting one** — the first pass quoted a 17.5% leg-day gap computed in SQL as
  a hypothetical, but that session had never been edited, and the history→feed path that would also
  have shown it is dead (see `sharedToFeed` below). Two more bugs fell out of consolidating: a heavy
  warmup single could flag a fake PR, and the `isPR` fallback compared a raw session-unit weight
  against `store.prs`, which is held in LBS — so a kg user's cards never showed a PR flag. `prNames`
  (the PRs actually hit) beats the stored-max guess when the caller knows it. Sim: `sim_cardvol`.
  The one affected card was repaired in prod (volume + sets rebuilt from its history row, isPR and
  ordering preserved); all 11 cards whose sessions contain warmups now match their history row.
  **The count was EIGHT, not five** — a sixth copy lived in `ProfileScreen.profileHistoryItems`
  (warmups right, but a 0.98 PR threshold vs the feed's 0.99, so the same session could show a PR
  badge on one screen and not the other), a seventh in History's "Volume by week" chart (`filter(set
  => set.done)`, no warmup exclusion and no per-session `cvt` — it printed 6.1k directly beneath a
  LIFETIME tile reading 3,850 for the same data), and an eighth in `lifetimeVolume`. When you
  consolidate, grep for the CONCEPT (`set.done`, `weight`×`reps`) and not just the variant you
  already found — the copies that look correct are still copies, and the weekly chart proved they
  drift.
- **A PR badge has ONE rule: `sessionPRNames(sess, prs)`** (which defers to `postWorkoutPayload`).
  History carried two more copies at a **0.98** threshold where the cards used 0.99, and one of them
  compared units backwards — it scaled the stored LBS pr UP by `LBS_PER_KG` for a kg session, so a
  kg lifter's top set had to beat ~2.2× its real PR and the badge could never appear. `store.prs` is
  LBS: convert the SESSION's weight *to* lbs, never the stored PR away from it.
- **A PLATEAU HAS ONE VERDICT: `detectDeloadNeeded(store, name, unit, repsTarget)`.** The banner and
  the per-set progression chips were two separate stall tests and they contradicted each other on
  screen. Each chip asked whether ITS OWN set index had gained reps since three sessions ago, so on
  Mo's real Lateral Raises the rows read `35×15 / 40×13 / 35×15 / 40×12` — deload and add-reps
  alternating, one line apart, under a banner saying "Plateau detected". Whether you have plateaued
  is a fact about the LIFT; ask it once and hand every row the same answer. The chips' 3-session
  threshold lost to the banner's 4 (chosen deliberately to cut false positives). Sims:
  `sim_stallcoherent` (maths) + `pw_stallcoherent` (the screen — the verdict now travels through a
  memo in WorkoutTracker, and a pure-function sim cannot see that wiring at all).
- **`topReps` IS THE TOP SET'S REPS, AND MOST PROGRESS DOESN'T HAPPEN THERE.** The stall test's
  "reps are flat, so it's a plateau" guard read only `topReps`. Mo opens 40×12 every session, so
  that series is dead flat while sets 2–4 climb underneath it: 40×12/11/10/8 → 40×12/12/10/9 →
  40×12/12/10/10, volume 1640 → 1720 → 1760. Every session his best yet, and the app told him to
  take 5 lbs off. `exerciseProgressed()` counts a gain in top weight, top-set reps, **total reps or
  volume** as progress. Anything reasoning about "did this exercise improve" must look past the top
  set — and must `cvt` volume/reps series into one unit, or a kg history read in lbs invents
  progress out of the conversion.
- **COMPARE THE BEST OF THE LAST TWO AGAINST THE BEST OF THE REST, not the newest against
  everything.** One short session — three sets instead of four because the gym was closing — drops
  volume through the floor without meaning anything, and a newest-vs-best test reads it as a stall
  on its own. Erring toward a missed stall is right here: the cost of a missed one is silence, the
  cost of a false one is being told to deload a session you just set a record on.
- **A BARE DATE KEY PARSES AS MIDNIGHT UTC — use `dateFromKey()`, never `new Date(key)`.** Every
  getter that reads it back (`getDate()`, `toLocaleDateString()`) is LOCAL, so west of Greenwich a
  key lands on the previous EVENING and the whole day reads one earlier. Mo reported the exercise
  screen's RECENT list and its chart axis disagreeing with the chart's hold-to-read tooltip by a
  day — and the TOOLTIP was the correct one, because it alone already anchored at local noon. Four
  sites had the bare parse (chart axis, RECENT list, the session list under it, the public profile's
  workout list). `dateFromKey` is the inverse of `dateKeyOf`, lives beside it, anchors at noon and
  still accepts a full timestamp for rows carrying `created_at`. Invisible in UTC and every zone
  east of it, which is exactly how it shipped — `pw_datekey` pins `timezoneId: America/New_York`
  and uses FIXED fixture dates, since a `Date.now()`-derived fixture drifts across the boundary the
  test exists to police.
- **A dnd-kit DRAG HANDLE MUST BE `touch-action: none`, AND CHROMIUM CANNOT TELL YOU OTHERWISE.**
  The day editor's handle was "improved" to `pan-y` so a thumb resting on the 38px tile could still
  scroll the form, on the reasoning that a stationary long-press starts no pan so the delay sensor
  wins the gesture anyway. Wrong on iOS: `pan-y` hands WebKit the VERTICAL axis, it can claim the
  gesture the moment the finger moves, waiting out the 200ms buys nothing, and a `preventDefault`
  after the browser owns the scroll cannot take it back. A reorder drag is vertical, so
  hold-then-drag scrolled the form and hold-to-reorder was dead on device for a week. It is a
  documented TouchSensor requirement, and every other grip in the app already had it.
  **`pw_reorder` could not see it twice over**: it drove the screen with `page.mouse`, which
  activates the PointerSensor on 6px of MOVEMENT and never touches the press-and-hold — and even a
  real-TouchEvent hold-drag reorders fine in Chromium, because no compositor scroll competes there.
  The property is the bug; assert the property. The suite now checks every handle's computed
  `touch-action` AND drives a genuine 320ms hold.
- **A SWIPE HINT MUST SATURATE AT THE REAL THRESHOLD.** The delete hint ramped over `threshold *
  0.75` while the comment beside it claimed it "reaches full strength exactly when the gesture
  would commit". At a 60px commit the resulting dead band was 15px and nobody noticed; moving to a
  third of the row made it 33px of travel that looks fully armed and deletes nothing. Also: a row
  with no `onDelete` must not get the long throw — one-set exercises slid 173px over bare
  background with no hint behind them and sprang back, which reads as "delete is broken". Sim:
  `pw_setswipe` (and note `sim_setswipe` can only ever test the `|| 380` fallback, because jsdom
  reports width 0 for every element — the measurement itself needs a real browser).
- **AN OVERLAY DOES NOT REMOVE THE DOM UNDERNEATH IT, AND `innerText` REPORTS IT ANYWAY.** Judging
  "which screen am I on" from `document.body.innerText` passed against a build where the overlay
  was stuck open, twice, in two different directions: once testing for the ABSENCE of "Activity"
  (the feed says "Your friends' activity", so it matched a screen where the overlay had never
  opened) and once for the PRESENCE of profile text that was there the whole time, covered. Use
  `elementFromPoint`, or count a node only the screen under test renders. Same family as the
  fixture rules above: four drafts of `pw_activity2` passed against the broken build before one
  measured the right thing.
- **A FULL-SCREEN OVERLAY NEEDS A LINE IN `switchTab`.** The bottom nav floats at zIndex 50 over
  overlays at 40, so a nav tap switches the tab UNDERNEATH: the icon lights up and the screen does
  not change. `showMessages` had the line; Activity did not when it stopped being a pseudo-tab.
  Any new overlay reachable while the nav is visible needs one too.
- **NEVER MAKE THE TAB SWIPE THE ONLY WAY OFF A SCREEN.** `handleSwipeStart` bails on any touch
  inside `[data-no-tab-swipe]`, which is every SetRow — so during a workout the swipe is dead over
  most of the screen. Measured on an ordinary 6-exercise session: **61% of the screen height
  silently refused to start a gesture**, so it worked from the header and did nothing from the sets,
  a thumb-width apart. The bottom nav was hidden during a workout at the time, which made that
  unreliable swipe the only exit; Mo reported the combination as the swipe feeling "laggy", and the
  first instinct — profiling frame times — found nothing, because nothing was slow. The nav is
  visible during a workout now, and hiding it had bought nothing anyway: the exercise scroller
  already padded by `NAV_CLEARANCE` throughout, so the icons sat over dead space rather than over
  set rows. The TOP bar is still hidden (the workout has its own header). Sims: `pw_workoutexit`
  (hit-tests all four nav buttons and then actually changes tab), `pw_workoutchrome`.
  **When a gesture is reported as "laggy", first check whether it fires at all** — a gesture that
  works two times in five is indistinguishable from a slow one.
- **A DESTRUCTIVE CONTROL NEEDS A VERB AND A CONFIRMATION.** The live workout's top-left button said
  "Cancel" and wiped the session on the first tap — no confirmation, no undo, and ambiguous next to
  a running timer ("cancel what, the rest timer?"). It says **Discard** now and goes through
  `confirmAction`, naming how many logged sets are at stake; the safe option is worded "Keep going"
  to match the Finish sheet, so the same word means the same thing in both places.
- **THE DAY PREVIEW'S REMOVE-EXERCISE "×" HAD NEITHER OF THOSE.** Found by the same critique as the
  muscle-colour bug above: a 20×20px "×" in the day editor's exercise list called `removeEx(i)`
  directly on click, and "Done" then saved that change permanently — no `confirmAction`, no undo,
  and no `.seshd-hit` halo on the smallest, most destructive control on the screen. Routed through
  `confirmAction` naming the exercise, matching every other destructive control in the app.
- **A NUMBER UNDER "LAST" MUST BE THE LAST TIME THIS EXACT DAY WAS DONE, AND THE APP ALREADY HAS
  IT.** The same critique's biggest product finding: the Day Preview showed a lifetime PR next to
  each exercise — often months old — instead of what was actually lifted last time, which is the
  number a lifter needs to know what to load today. `getLastExerciseSession()` already existed
  (built for the progressive-overload engine) and needed no new tracking; wired in as a `Last: W×R
  · W×R · W×R` line under each exercise, `cvt()`'d into the day's display unit per the existing
  raw-numbers-in-the-source-session's-unit rule. The PR badge stays — it's real motivational value —
  but stopped being the ONLY number, and see the badge-contrast entry above for why it also needed
  a new fill.
- **A SHELL ELEMENT THAT APPEARS AND DISAPPEARS PER TAB CANNOT BE RIGHT DURING A SWIPE.** The top
  bar is an IN-FLOW flex child above the swipe track, and it was gated on
  `!(workoutActive && tab === "tracker")`. `tab` only flips when the swipe COMMITS — 240ms after the
  glide starts — so the incoming panel was laid out one top-bar taller for the entire gesture and
  then snapped. Measured in Chromium, where `env()` insets are 0: the track was **926px mid-drag and
  879px after commit**, a 47px pop; on a notched iPhone the inset makes it ~95px. A gesture shows
  TWO tabs at once and there is only one shell, so any per-tab answer is wrong for one of them. The
  gate is gone; the workout header stopped claiming `env(safe-area-inset-top)` in the same change,
  because the top bar owns it again (one-owner rule). `workoutActive` had no readers left after
  that and was deleted with its `onSessionChange` plumbing. `pw_workoutexit` §4b asserts the track
  is the same height on every tab — a cheap, general form of the check.
  **A FIXTURE THAT DRIVES A GESTURE AT A FIXED `y` ENCODES THE CURRENT LAYOUT.** `pw_inertfix`
  swiped at `y=500` under a comment reading "the tab bar is hidden during a workout"; the moment
  the layout shifted by one row that coordinate landed inside a SetRow and the swipe silently did
  nothing, failing a check about unit conversion that had nothing to do with swiping. Reach a
  screen the way a user does (tap the nav) unless the gesture itself is what you are testing.
- **"NOTHING TO LOSE" MUST MEAN EMPTY, NOT UN-TICKED.** The Discard sheet counted with
  `workingDone`, which requires `done` — so a lifter who had typed every weight and rep without
  hitting the checkmarks was told "Nothing has been logged yet, so there's nothing to save"
  immediately before losing all of it. It also walked EVERY exercise while `cleanEx` saves only
  named ones, so a blank Quick Start row inflated the number the sheet quoted. Both classes are
  already in this file (COUNT WHAT GETS SAVED; two set shapes) — a confirmation dialog is a
  reporting surface and inherits every one of those rules.
- **AN OFFSET DERIVED FROM `store.posts.length` IS WRONG THE MOMENT ANYTHING ELSE MERGES INTO IT.**
  `loadFeed` started merging your own posts in (so Activity survives feed pagination) and
  "Load older posts" kept using the store's length — so the offset overshot by the number of merged
  own posts and skipped a whole page of everyone else's. Track the paginated count separately
  (`feedPagedCount`). Related: the activity re-baseline must wait for `feedLoadedOnce`, not just
  `!dataLoading` — dataLoading covers loadUserData and clears BEFORE the posts land, so the
  re-baseline banks 0 and the phantom badge returns a moment later.
- **A SURFACE THAT IS DARK IN BOTH THEMES NEEDS `ACCENT_ON_SLAB`, NOT `C.accent`.** The minimised
  rest bar pins its text and buttons to fixed light values for exactly this reason, then used
  `C.accent` for its ring — which on the light theme is the daylight lime chosen to read on WHITE,
  computing to a dark olive over a near-black slab. And check whether a `backdrop-filter` is doing
  anything: behind a 94% opaque fill it is a blur layer over your most-scrolled list, buying
  nothing.
- **A set COUNT and the volume printed beside it must come from the same list.** Four places paired
  `filter(s => s.done).length` (warmups included) with `sessionVolume()` (warmups excluded), so the
  same line read "5 sets · 3,850 lbs" for a volume drawn from 3 sets — including the LIVE workout
  header you stare at all session, History's session cards, the group-share picker and the
  new-post picker. All use `workingDone()` now; the live counter's `total` excludes warmups too, or
  the counter could never reach its own target. `{done}/{total}` is display-only — no division — so
  a warmup-only session showing "0/0 sets" is honest, not a divide-by-zero.
- **`pw_consistency` is the tool for this class.** Grep finds duplicated formulas; that run seeds ONE
  workout containing warmups and reads every screen that reports a number about it (History lifetime
  tile, weekly chart, session card, profile card, exercise detail), asserting they agree. It is what
  caught the weekly chart printing 6.1k under a lifetime tile reading 3,850. Run it after touching
  any volume/set/PR maths. `pw_unposted` is its companion: an unposted workout must stay out of the
  FEED while still counting toward workouts, lifetime volume, the weekly chart, PRs, muscle balance,
  streak and Body Battery — all 17 checks assert exactly that.
- **★ EVERY FIXTURE IN THIS BATTERY STARTS WITH DATA ALREADY IN THE STORE, WHICH IS WHY THE
  NEW-USER PATH KEEPS SHIPPING BUGS.** `pw_journey` walks signup and then immediately logs a
  workout; every other suite seeds history, PRs or a program. So the state nothing covered was the
  one three shipped bugs lived in: an account that is signed in, onboarded and holding NOTHING
  (`PROGRAM_TEMPLATES` — every new signup got the error boundary for twelve days; the onboarding
  starter program's bare `setStore`; import-by-code). `pw_freshaccount` seeds exactly that store —
  no history, no prs, no prEvents, no programs, no posts, no bodyLog, no activityHourly — and
  walks all four tabs, History, the Weekly Review and the profile's composites. **The store's
  emptiness IS the fixture**: adding a convenience default to it switches off the whole file.
  What it asserts, and why each one rather than "the screen has text on it": each tab's OWN
  empty-state copy (the three that were deliberately made different from each other would still
  put text on all three if a regression collapsed them back onto one template); History's three
  stat tiles read a real `0` (a missing value renders as an empty box that reads as a permanent
  loading state); the Weekly Review's zero-data copy specifically, because that feature had NEVER
  once run and its `todayMs` ReferenceError surfaced as a generic error state with no cause;
  Body Battery saying **"Est. start"** and not "Woke at" (with no HealthKit there is no measured
  wake — the number is honest only because the label says estimate) plus a finite 0-100 level;
  and the strength score staying GATED behind its unlock copy rather than printing a number
  derived from a bodyweight nobody logged. Plus a junk sweep over every screen's rendered text
  (`NaN`/`Infinity`/`undefined`/`[object Object]`/`▲ 0%`) — the tells of a number computed from
  nothing, which is the specific failure mode of "no data yet". Red-proofed three ways
  (caption forced to "Woke at"; the zero-data review replaced with an error state; a `NaN` injected
  into the profile), each check failing on its own. **The audit that produced it found NOTHING
  broken** — every empty state was already real, specific copy — which is precisely why it became a
  file: a clean walk with no standing guard is worth nothing next month. **A cold-context audit of
  the suite itself then found three probe-quality defects, all fixed, one general:**
  `page.keyboard.press("Escape")` is a NO-OP on `<Sheet>` — only ConfirmHost, ReportHost and the
  comment-edit input listen for Escape — so the Weekly Review sheet stayed open and two later
  sections measured the profile THROUGH it, passing only because `innerText` reports covered DOM
  (the documented overlay trap, hit from a new direction: not a wrong assertion, a wrong
  ASSUMPTION about how to leave). Close a sheet the way a finger would (its × / backdrop) and
  assert it actually closed. Also: the History-tile regex was left-unanchored so "10\nTOTAL"
  satisfied "reads 0" (anchored now — the pw_daysets class again), and the review's junk check
  passed vacuously on an empty string (tied to `wr.length > 0`).
- **Where an UNPOSTED workout belongs (settled, Aug 1):** History and your OWN profile — never the
  feed. `ProfileScreen.profileHistoryItems` builds cards from all of `store.history` when `isMe`,
  minus the ones already shared as posts, so your Workouts count = posted + unposted; viewers other
  than you see only real posts (`isMe ? … : []`). The feed shows what you chose to POST. The old
  `historyFeedItems` block in AppInner, gated on a `sess.sharedToFeed` flag that nothing ever set
  and that has no column behind it, was dead code and is DELETED — don't reintroduce it; putting
  un-posted training in the feed publishes what the user didn't share. Sim: `pw_unposted`.
- **Consolidating N copies into one helper changes edge cases the copies handled by accident.**
  Routing `detectDeloadNeeded` through `epley1RM()` was right, but the helper correctly refuses to
  estimate from a 0-rep set and returns 0, where the inlined `w × (1 + Math.min(r,12)/30)` returned
  `w`. `topReps` is the reps of the HEAVIEST set, so one set ticked done with a blank reps box
  produces it — and a 0 in that series reads as catastrophic strength loss and can fire a false
  deload banner telling the lifter to drop weight. Guarded with `Math.max(1, s.topReps || 0)`.
  Sim: `sim_deload0`. When you unify duplicated maths, diff the OLD behaviour at every boundary
  (0, 1, negative, NaN, empty), not just the case that motivated the change.
- **Volume/set counts have ONE definition: `sessionVolume()` / `workingDone()`.** Never inline
  another `sets.filter(s => s.done).reduce(...)`. Seven inline copies had drifted apart — the
  finish summary excluded warmups while History, the feed, Profile and the weekly/lifetime stats
  counted them, so the same workout read ~34% heavier in History than on the summary that saved it.
  A working set is `done && type !== "warmup"`; sets with no `type` are legacy working sets and
  must still count. Same rule, second instance: a PROGRAM exercise's set count is `progSetCount()`
  — the built-in templates and the day-preview "+ add" path write only `reps:"4×5–8"` and no
  `sets` field, and the three readers each guessed differently (start=4, editor stepper=3,
  reorder list="0 sets"). `progSetCount` handles both shapes: a live session's `sets` ARRAY (0 is
  a real answer) and a program's count-or-absent (leading `N×` in reps, else 3).
- **`ExerciseInput` has TWO callbacks and picking the wrong one is a shipped bug.** `onChange`
  fires on every KEYSTROKE (for the row editors, which bind it to a name field); `onSelect` fires
  only when a name is COMMITTED — dropdown pick, custom-exercise create, or Enter. Both "+ ADD
  EXERCISE" boxes had an add-an-exercise handler on `onChange`, so typing "Bench Press" in Build
  Your Own added an exercise named **"B"** on the first keystroke, and the caller's
  `key={…exercises.length}` remount then wiped the box — the rest of the name went nowhere and the
  dropdown could never filter. Adding by typing was impossible. If a new call site means "give me
  the finished name", use `onSelect` (+ `clearOnSelect` for an add box), never `onChange`. A
  `key` that remounts on list length is the tell that someone was papering over this.
- **`ExercisePickerSheet` is the big "Add Exercise" screen; `ExerciseInput`'s own dropdown is now
  ONLY for correcting an already-added exercise's name.** Mo, from a Strong-app screenshot: "should
  we just sorta copy Strong app... what we have now doesn't look that great" — `ExerciseInput`'s
  inline dropdown capped results at 10 inside a ~320px floating box below the field, which is what
  he was pointing at. `ExercisePickerSheet` is a real `<Sheet>` sized near-fullscreen (Strong's own
  "large pop screen," explicitly NOT a full-screen route), with a real search field, the same
  category chips, a Recent section, and — when browsing with no query — the full library grouped by
  muscle instead of a flat capped list. Wired into all four "+ Add Exercise" entry points (live
  workout, the program day editor, the day-preview edit sheet, and ProgramBuilder's "Build Your
  Own"); the per-row rename fields (`ExerciseInput value={ex.name} onChange={...}`, live workout
  and the day editor) are UNCHANGED on purpose — correcting a typo on a row that's already there is
  a different, smaller interaction than browsing to add one, and rewriting those risked the
  index-keyed staleness trap two entries below this one. Picking a result (or pressing Enter on a
  typed name — same direct-commit escape hatch `ExerciseInput` has, easy to forget when rebuilding
  the UI around it) closes the sheet immediately rather than clearing and staying open; adding a
  second exercise means reopening it. `canCreate` (the custom-exercise flow) only lights up where
  the caller already threads `store`+`setStore` through — ProgramBuilder and the day-preview sheet
  never got that plumbing even before this component existed, so parity was kept rather than wired
  net-new. Sim: `pw_addex` drives the sheet end-to-end (typing doesn't add anything until committed,
  the list filters, a pick adds exactly one exercise with the full name and closes the sheet, Enter
  commits a typed custom name and also closes it). One test-only note: the row's 44pt `.seshd-hit`
  hit-area halo paints on top of its own text per normal CSS stacking order (see the tap-target
  entry below), so a real finger tap lands on the invisible halo and bubbles to the row's onClick —
  Playwright's strict actionability check can't tell the "intercepting" element IS the handler's
  owner, so the test clicks with `force:true` there, same as any other `.seshd-hit` row.
- **A component that copies a prop into `useState` goes stale, and index keys are what expose it.**
  `useState(value)` runs once; if the parent later changes `value` without remounting, the mirror
  never updates. The program editor keys its exercise rows by INDEX, so reordering a day reused
  every `ExerciseInput` instance and each name field kept showing the exercise it mounted with —
  while the genuinely controlled reps/rest fields beside it moved. The save was correct the whole
  time; it just looked like "reordering doesn't stick". Either key by a stable id or resync the
  mirror on an external `value` change (compare against a `useRef` of the last prop so typing,
  which keeps the two in lockstep, can't be clobbered). When a reorder "doesn't stick", check what
  the STORE holds before believing the screen.
- **Only ONE shell element may reserve the status bar.** The offline bar, the guest banner and the
  top bar each padded by `env(safe-area-inset-top)` independently, so any two on screen at once —
  offline + guest, or offline while signed in — stacked TWO full status bars of dead space. The
  rule is: the topmost VISIBLE one owns it (offline > guest > top bar) and the others use flat
  padding. Sim: `pw_topbanners` (env() is 0 in Chromium, so it counts which elements *ask* for the
  inset rather than measuring pixels).
- **Body Battery must be WINNABLE and still honest.** Mo: "no one will ever have a good score." He
  was right about a specific case — measured, a normal session on a mediocre night collapsed the
  number (his real reading: 7/100). Two causes: (1) **sleep was counted twice** — once inside
  `recoveryScore` (~25% of it) and again as a Morning Charge modifier that could subtract another
  16; it's a nudge now (max −8), and if sleep needs more weight, change its weight INSIDE
  `recoveryScore`, not there. (2) one ordinary workout drained 24–30 points of a scale whose
  realistic top is ~85 — `4 + 0.6/set` then, so 20 sets costs 16 and 26 costs ~20. **Raised Dec 15 2026 (Mo: "charge like Garmin", most people never log RPE) to `6 + 0.75/set`, cap 30**: 12 sets 15, 20 sets 21, 26 sets 26. `sim_bbscale`'s good-day/wrecked-day pins still hold; `recoveryTimeHours` was re-anchored so its hours did not move. Post-fix spread:
  rested rest day 87, rested hard session 67, average night + normal session 48, 4h sleep + hard
  session 24, ideal 95. **The point of the number is to tell you when to back off, which it can't do
  if every session lands in the red — but "fixing" it must not make it flattering either.**
  `sim_bbscale` pins BOTH ends (a good day must clear 80, a wrecked day must stay under 40 so the
  "Low battery" copy still fires); `build/bb_probe.mjs` prints the whole distribution for tuning.
- **A HARD CEILING MAKES THE TOP OF A SCALE FLAT, AND A FLAT SCALE STOPS SAYING ANYTHING.** Three
  separate numbers had this, and Mo found all three by looking at them and saying "that can't be
  right". Activity drain was `min(18, raw)` and raw hits 18 at ~14k steps — measured, 14.6k / 22k /
  36.6k / 58.5k / 87.8k steps ALL reported the same Body Battery. Workout drain was `min(32, …)`
  while `sessionDrain` already caps one session at 24, so a two-a-day (48) and a three-a-day (72)
  were the same number. And both heart terms in `recoveryScore` CLAMPED — HRV scored a perfect 1.0
  at just 8% above your own baseline, so waking at 100/100 took a good night, not a great one.
  `softCap(raw, knee, max)` is the shared fix: linear to the knee, then compressed but still
  RISING, asymptotic to max. **Put the knee above where an ordinary day lands** — activity (12,30)
  leaves anyone under ~9k steps untouched, workout (24,44) leaves a single session of ANY size
  untouched — so the change is invisible to most people and only opens up the top. Both the
  headline and the 24h curve must go through it; and ROUND the result, because `sessionDrain`
  returns integers and nothing downstream rounded, so the first cut rendered a headline of
  "37.023884238244044". Sims: `sim_stepscale`, `sim_bbtop`.
- **A FLAT CEILING ONE LEVEL DOWN IS STILL A FLAT CEILING** — and fixing the daily one is what
  exposed it. The 24h curve clamped each HOUR at `Math.min(6, …)` while the headline had no
  per-hour limit at all, so an athlete doing 12k steps + 600 kcal in one hour (raw 13.3) was
  recorded as 6, the same as a brisk walk. The old hard `min(18, …)` hid the mismatch because both
  sides saturated on exactly 18; a soft cap never saturates, so it surfaced. `softCapHour` (knee 4,
  max 9) and `activityRawSinceWake(store, wakeMs, now)` are the fix — ONE function both sides call,
  same buckets, same hours, so they agree by construction. **Targeting `bb.activityDrain` from the
  curve WAS TRIED and is worse** (it forces 7/hour through a 6/hour model: a 3-point correction
  became 11). A shared MODEL, never a shared answer. Two related traps: the headline's rest walk
  must spend activity in the hours it ACTUALLY happened — smearing the day's total across the
  waking span charges a runner's quiet morning for effort that never happened, drops the level
  early and manufactures room for rest credit the battery has no space for (that smear was the
  entire remaining gap once the activity models were unified) — and a fixture must fill buckets
  only for hours that have ELAPSED, because pre-filling the current hour hands the headline steps
  nobody has taken and invents an 8-point gap that is the fixture's fault.
- **A VALIDITY RULE THAT CANNOT TELL TWO CAUSES APART MUST BE GENEROUS.** The sleep window's span
  rule rejects when time-in-bed exceeds time-asleep by more than the slack — meant to catch a nap
  MERGED into a night, but it cannot distinguish that from a BROKEN NIGHT. `sleepHours` is summed
  asleep minutes (`pickSleepBlock` unions the covered intervals), so at +3 a day sleeper in bed
  08:00-17:00 who actually slept 5.7h was rejected, lost a correct 17:00 wake to the guessed 07:00
  one, and was charged 8 points she hadn't earned. The population hurt is whoever's real wake is
  far from 07:00 — night shift, day sleepers. Slack is 4h with a separate 12h ceiling on a single
  sleep episode (`MAX_ANCHOR_SPAN_H`, deliberately NOT `MAX_SLEEP_SPAN_H`=16, which
  `pickSleepBlock` uses for a different job). When a heuristic has two possible causes and you can
  only see the symptom, tune it to spare the legitimate one and let a different rule catch the bad
  one. Sim: `sim_sleepwindow` §2.
- **NEVER LET A TEST'S EXPECTED VALUE COINCIDE WITH ITS FALLBACK'S VALUE.** `sim_sleepwindow`'s
  "good" fixture woke at 07:00 — which is exactly the estimated anchor used when no window is
  trusted — so "window used" and "window ignored" both printed 56 and every assertion compared 56
  to 56. An audit made BOTH call sites discard the window (`const trusted_ = null`) and the file
  stayed fully green while every night-shift user, late riser and early bird silently got an
  assumed 07:00 day. The reference now wakes at 10:00 and §0 asserts it differs from the no-window
  answer. Related: when comparing a case against a "without X" reference, strip ONLY X — two checks
  failed purely because the reference reported different `sleepHours`, which moves `charge0`.
- **A BACKGROUND VALUE HAS TO CLEAR EVERY THRESHOLD AT ONCE.** `sim_sleepwindow`'s baseline hour
  had to sit below `REST_STEPS_PER_H` (250) so rest recharge stays live, below `AWAKE_STEPS_PER_H`
  (120) so it doesn't drag the estimated anchor to hour 0, and yet NOT be so quiet that every hour
  is restful — rest recharge is capped at `charge0`, so a wholly restful day pins both models to
  that ceiling and hid the exact difference the test existed to detect (a trusted 10:00 wake and no
  window at all both read 91). Reading in the late morning instead of the evening was the fix.
- **HOUR WALKS MUST BE ANCHORED IN LOCAL TIME.** The headline's rest walk started at
  `Math.ceil(wakeMs / 36e5) * 36e5` — a UTC hour boundary, which is only a local one at whole-hour
  offsets. In Nepal (+5:45) a 07:00 wake rounded to 07:45 local and every step read the hourly
  buckets out of phase: headline 89 under a chart ending at 91. Walk from the wake time itself, as
  the curve's phase D does. Sweep sub-hour zones — `Asia/Kathmandu`, `Asia/Kolkata`,
  `Australia/Lord_Howe`, `America/St_Johns` — not just whole-hour ones; a whole-hour-only sweep is
  what let this sit.
- **TWO CALLERS THAT JUDGE THE SAME DATA MUST SHARE THE JUDGEMENT, NOT JUST THE DATA.** Both Body
  Battery models decide where your day starts from the persisted sleep window. The curve ran a
  full trust test (a start AND an end, ordered, span <=16h, span no more than 3h beyond the sleep
  it claims to contain); the headline accepted any `sleepEnd` inside 20h. Measured on one store: a
  window of 23:00->11:00 claiming 7.5h gave headline 77 / chart 56, and the headline was the
  FLATTERING side every time — a late wake means fewer awake hours AND pushes the morning's
  activity outside its window. `trustedSleepWindow(store, now)` is the one test now. When two
  functions read the same field, check they also VALIDATE it the same way — sharing the input is
  not sharing the model. And when pinning agreement in a sim, pin the absolute values too: a test
  that only compares the two numbers can be satisfied by breaking the correct one.
- **A WINDOW IS A CEILING IN DISGUISE, AND A GUESSED ANCHOR MAKES IT FLAT.** Bounding the day's
  activity to `[wake, now]` is right — steps recorded while you were genuinely asleep are the
  watch on the nightstand — but the wake anchor is a GUESS (07:00) whenever no watch recorded a
  sleep window, i.e. every phone-only user every night. Bounding to a guess discarded everything
  before it: measured on `2026-07-31j`, a shift walked 03:00-06:59 read at 20:30 gave the SAME
  battery (71) for 6.5k / 14.5k / 26.5k / 42.5k / 66.5k / 106.5k steps. Same failure class as the
  hard `min(18, …)`, reached from the opposite direction, and invisible because the sheet still
  printed the full step count beside the un-charged drain. `earliestActiveHourToday()` is the fix
  and it is the MIRROR of the existing bedtime gate: steps prove you were AWAKE, never that you
  were asleep, so evidence only moves an ESTIMATED anchor earlier, only within today, and never
  over a measured HealthKit window. Both models take the anchor from it — moving only the headline
  swaps a flat number for a 20-point endpoint cliff. `AWAKE_STEPS_PER_H` is one shared constant
  because the two sleep gates must agree about what counts as awake. Known limit, deliberate: when
  activity runs straight through the estimated night (03:00-07:00, no watch) the bedtime gate has
  already consumed those steps and pushed bedtime to its 04:00 cap, so the pull-back is refused and
  the chart under-draws there — the headline is right and the pin absorbs it, same as pre-fix.
  Sim: `sim_wakeanchor`.
- **A FIXTURE'S "BACKGROUND" VALUE CAN SWITCH OFF THE FEATURE UNDER TEST.** `sim_stepscale` §4b
  used a 500-steps/hour baseline hour, which sits above `REST_STEPS_PER_H` (250) — so
  `restfulHourRecharge` returned 0 for every hour of every fixture, `restRecharge` was 0
  throughout, and the rest-walk half of the fix could be reverted with the whole suite staying
  green. The assertion was sound; the ambient value made half of it unreachable. When a test
  covers two changes, revert them SEPARATELY and confirm each goes red on its own.
- **DON'T MEASURE HEADLINE-vs-CURVE AGREEMENT THROUGH THE PINNED ENDPOINT.** The pin overwrites the
  last point WITH the headline, so it can only ever report agreement — which is exactly why this
  divergence hid for a week. "How far did the last point move" is no better: it conflates a
  genuinely steep hour with a pin correction, and a hiker really does lose 9 points in an hour at
  11k steps. Measure the SECOND-to-last point, which the walk produces and the pin never touches,
  against the headline computed at that same instant. On the code this replaced that read 8 (trail
  run) / 9 (hike) / 15 (marathon) / 16 (ultra) against 1 for the ordinary day that was the only
  shape ever tested; it is 1 everywhere now. Section 4b of `sim_stepscale`.
- **A "nudge" must not be able to push a number past what the thing it nudges already earned.**
  `charge0` is `55 + recoveryScore * 45`, which already reaches 100 at a perfect score — then the
  sleep modifier added up to +7 on top and clamped, so every score from ~0.91 up printed exactly
  100. Sleep is a quarter of the score that produced charge0, so pushing past it counts sleep twice
  in the flattering direction. It is capped at the score's own ceiling now and can still reduce.
- **A statistic computed over a WINDOW quietly blends periods.** Making resting HR a median over the
  36h read window was the fix for a second app polluting the reading — but a watch writes about ONE
  resting-HR row per morning and a 36h lookback at 09:00 reaches back to 21:00 the day before
  yesterday, so the window normally holds two and the median of two is their average. Measured:
  yesterday 66 + today 62 displayed 64, and yesterday 70 + today 58 ALSO displayed 64. Group by
  DAY and take the newest group — that keeps the multi-source defence without averaging across
  days. (Also worth saying out loud to users: Apple's "lowest heart rate" is the minimum sample of
  the night and is a different metric from resting heart rate; it reads several bpm lower and that
  is not a bug.)
- **A gate that needs data B must not silently delete everything about data A.** The strength-score
  chart dropped every snapshot with no body-weight entry at or before its cutoff — the score is
  bodyweight-relative, so it "needs" a weight. Measured on live data: first workout 10 May, first
  weigh-in 4 June, and a three-month-old account with 58 workouts drew THREE points. Bodyweight
  moves slowly; the earliest weight on record is a far better stand-in than nothing. Related, same
  chart: the weekly→monthly switch was at 12 weeks, where a monthly chart has only three month-ends
  to draw — an account crossing that line went from a dozen points to almost none. It is 240 days
  now. Sim: `sim_scorehist`.
- **A LABEL THAT NAMES NO WINDOW WILL BE READ AS "NOW".** The resting-HR card said "trend" and
  "−6 bpm vs earlier" over a 60-day, one-point-per-day sparkline; it was reasonably read as the
  last 24 hours. Say the window.
- **A THEME'S TEXT TOKENS MUST CLEAR WCAG AA AGAINST *BOTH* SURFACES THEY SIT ON, AND A DESIGN
  SWEEP SHOULD MEASURE IT RATHER THAN EYEBALL IT.** An accessibility pass computed real contrast
  ratios (not a guess) against `THEMES.dark`/`THEMES.light`'s actual hex values and found real
  AA failures on real content, not decoration: dark `muted` 3.73:1/3.22:1 (bg/surface), light
  `muted` 2.25:1/2.45:1, light `sub` 4.39:1 (used in 300+ places), light `gold`/`red`/`green`/
  `orange` as text 2.70–4.31:1 — all on small (9–13px) real text: body-map labels, section
  kickers, error messages, "Delete"/"Leave Group", PR/ADMIN badges. All eight fixed by nudging the
  token's lightness (dark: lighter; light: darker) just far enough to clear 4.5:1 against both
  `bg` and `surface`, preserving hue. One real side effect: light `sub` and `muted` had to converge
  to nearly the same value to both clear the floor, so that theme's two de-emphasis tiers are now
  hard to tell apart — if that distinction matters again, use weight/letter-spacing to separate
  them, not lightness; there's no more contrast budget to spend there. Standing check:
  `sim_a11y` (contrast) recomputes from the THEMES source text itself, not a hardcoded copy of the
  hex values, so it can't go stale the way a pinned-expectation test would.
- **AN ICON WITH NO LABEL IS SILENCE TO A SCREEN READER.** The same audit parsed the JSX-transformed
  bundle for `<button>` elements whose every child is an icon/svg and which carry no
  `aria-label`/`title`, and found 7: three "×" close buttons, two back chevrons, a share-code-entry
  close, and the exercise-row icon that opens exercise detail. All seven have a near-identical twin
  ELSEWHERE in the same file that already has the label correctly — these were stragglers missed
  when the pattern was copy-pasted, not a systemic gap. Fixed by adding the matching label; the
  exercise-row button's label is conditional (`aria-label={ex.name ? \`${ex.name} details\` :
  undefined}`, matching the same condition that gates the button's own click handler). Standing
  check: `sim_a11y` (+ `build/a11y_scan.mjs`) walks the transformed AST rather than grepping —
  intentionally CONSERVATIVE, it only flags what it can prove is icon-only (a literal/template
  child or an icon-shaped component, nothing dynamic), so a clean run means "no PROVABLE misses,"
  not "certainly zero." It accepts a conditional `aria-label` whose consequent has real text as
  covered, since a label gated on the same condition as the click handler is correct, not a gap.
- **Duplicated formulas: grep the CONCEPT and consolidate, but NEVER with a blind regex.** The
  local date-key template `${d.getFullYear()}-${String(d.getMonth()+1)…}` was written out THIRTEEN
  times (Body Battery, activity reads, RHR trend, body-weight log, streak, strength snapshots) —
  all byte-identical, so nothing had drifted, but the volume maths had eight copies and two of
  those HAD. It is `dateKeyOf(t)` now, a function DECLARATION rather than a const because several
  callers sit above it. **The consolidating regex also rewrote the body of `dateKeyOf` itself into
  a call to `dateKeyOf`** — infinite recursion, app dead at boot, 27 sims red. Always re-read the
  helper's own definition after a mechanical replacement.
- **A HEALTH FIXTURE MUST BE AS SPARSE AS THE REAL DATA, or it proves nothing.** An Apple Watch
  writes a HANDFUL of HRV rows a night, hours apart — not one every 20 minutes. A fix for the
  recovery HRV window shipped looking correct because every fixture in its sim used 24 samples per
  night, 8-24x real density. At real density the same code failed three separate ways: a sparse
  night never cleared its "2h of span = a night" test so the fix was inert; a night split by a
  charger gap resolved to the EARLY half and the staleness guard then deleted the reading; and a
  night whose samples were >3h apart collapsed to ONE sample, so "today" was a raw reading while
  the baseline was a median. Contiguity/density heuristics are the wrong tool here — bucket by
  local noon-to-noon NIGHT and ask whether the bucket contains a small-hours sample. Same rule for
  steps/sleep/RHR fixtures: check what the device actually writes before trusting a green sim.
- **Excluding a self-referencing sample from a baseline must drop the whole KEY, not a timestamp.**
  Cutting at "the first sample of the scored night" left that night's PRE-SLEEP readings (the
  overnight filter starts at 22:00, bedtime is later) in the baseline as their own extra group —
  and awake HRV runs low, so it dragged the baseline down and the score up every night. It could
  even satisfy the "at least 3 nights of history" guard using the scored night itself.
- **A missing signal must not be able to RAISE a score.** `recoveryScore` renormalises over the
  signals present, which is right — but it also means dropping a signal scores it as whatever the
  others say. At-baseline HRV maps to 0.73 while at-baseline resting HR maps to 0.75 and 8h sleep
  to 1.0, so a day the watch failed to record HRV scored 87% against the same day's 80% with a
  complete normal read: "we couldn't measure half your recovery" outranked "we measured it and
  it's fine". An unknown signal is now CEILINGED at what a typical reading would have produced —
  ceilinged, not substituted, because substituting also lifts a genuinely bad day. And a thin read
  can't reach the top verdict band at all. **Don't implement that ceiling as a flat `Math.min`** —
  the first cut used `min(score, 0.75)` and the sleep factor is >=0.78 past 7h, so 7h, 8h and 9h
  all clamped to exactly 0.75 and a phone-only user's number stopped distinguishing anything.
- **Sleep STAGES feed recovery, not just duration (built Aug 1).** Apple Health returns sleep split
  into deep / core / REM; the app read those samples and threw the stage away, so eight broken hours
  scored identically to eight restorative ones. `stageMinutes()` now unions the per-stage intervals
  for the chosen night (union, not sum — two sources writing the same night is the bug that once
  turned 8h into "16h"), and `readRecovery`'s sleep component multiplies its duration factor by
  `0.85 + 0.15 × min(2, q)` where `q = 0.5·(deep%/0.16) + 0.5·(rem%/0.21)`. Design constraints worth
  keeping: a TYPICAL night is neutral (q = 1 → ×1.0) so most people see no change, duration still
  gates (five perfect hours are still five hours), the floor is 0.85 and the ceiling 1.15, and a
  device reporting an undifferentiated "asleep" with no stages is treated as UNKNOWN — skipped
  entirely — because unknown must never read as bad. Sim: `sim_sleepstage`.
- **`trainingLoadRatio()` is the acute:chronic workload ratio** — last 7 days' average daily volume
  over the 28-day average, i.e. Garmin's "training load" and the best-established injury-risk signal
  in sports science. Bands are the standard 0.8 / 1.3 / 1.5. It needs no data we didn't already have
  (a lifter against their own history, so units and exercise selection cancel — verified: a kg
  history read in lbs gives the same ratio). **It returns `null` rather than a number when the
  history can't support one** (span < 21 days or < 6 sessions in the window): a ratio off a handful
  of sessions is noise dressed as insight, and this number is meant to change what someone does.
  Sim: `sim_acwr`. **The guard must look INSIDE the window**: the first version measured `oldestMs`
  over ALL history while the sums came only from the last 28 days, so six sessions on ONE day plus a
  single 400-day-old row returned "4.00 — Spike — this is where injuries happen". Anyone with
  imported history returning from a break hit it. Now: >=6 sessions, spread over >=4 distinct days,
  >=2 of which are OUTSIDE the acute week. Also bucket by CALENDAR DAY anchored at local noon on
  BOTH ends — comparing a noon timestamp against `Date.now()` gave today's own session a negative
  age, so the future-date guard silently dropped the morning workout that most changes the number,
  and the band flipped at 12:00 with no new data.
- **Missing health signals are EXCLUDED, never scored as zero.** `recoveryScore` is a weighted mean
  of whatever exists — HRV 0.5, resting HR 0.25, sleep 0.25 — renormalised by the weights actually
  present, so a night the watch didn't record doesn't read as "no recovery". The fallback ladder
  (verified, not assumed): HRV+RHR+sleep → full score; HRV but no sleep → HRV+RHR renormalised and
  the Morning-Charge sleep nudge skipped; sleep but no HRV → `40 + sleepHours × 6` clamped 40–90;
  **nothing at all (dead/unworn watch) → estimated from training recency**, `70 + daysSinceWorkout`
  steps, i.e. 70 trained-today / 74 / 78 / 82+, capped 88. Don't "fix" a missing signal by
  substituting 0 — that's the difference between "we don't know" and "you're wrecked".
- **The daytime curve RECHARGES during still hours (built Aug 1).** It used to only ever fall —
  `charge0 − awakeDrain − trainingDrain − activityDrain`, every term growing — so a morning lifter
  dropped early and declined all day regardless of rest (70 → 57 across 16h of doing nothing).
  `restfulHourRecharge()` credits +2/h for an hour with ≤250 steps AND ≤40 kcal (net ≈ +1.1/h once
  the 0.9/h awake drain is netted off). **Guards that matter:** only counted when
  `activityHourlyDate` is TODAY — without fresh buckets you cannot tell "resting" from "no data",
  and assuming rest would hand a free recharge to everyone without a watch; an all-empty read is
  treated as no data; and the total is capped at `charge0`, because the number means "energy left",
  not "energy earned". Surfaced as a "Rest recovery +N" tile so a rising line has a visible cause.
  Sim: `sim_bbrest`.
- **The headline and the 24h curve have diverged THREE times — sweep it, don't spot-check it.**
  `computeBodyBattery()` and `computeBodyBatteryTimeline()` model the same day twice, and the
  symptom is always the big number disagreeing with the end of the chart directly beneath it. A
  Fable-5 audit found three more on Aug 1: (a) pre-dawn with NO HealthKit sleep window — every
  phone-only user, every night — the headline rolled its wake anchor to yesterday 7am and kept
  draining while the curve assumed a 10pm bedtime and drew a RECHARGE, and the endpoint pin can't
  reconcile them because it deliberately skips recharge points (05:30 read headline 40 / curve 71).
  Fixed by treating the app being OPEN as evidence of being awake: pre-dawn with no real window,
  push the estimated bedtime to `now`. (b) the curve applied STALE `activityHourly` buckets with no
  freshness gate, unlike its two siblings. (c) `restRecharge` was order-blind. `sim_bbmatch` and
  `sim_bbrest` pin single clock times and missed all three; **`sim_bbdiverge` sweeps the rollover**
  and is the one to extend.
- **Rest credit must be walked IN ORDER, not summed and clamped.** A still hour while the battery
  sits at `charge0` stores nothing — you cannot fill a full tank. Summing every still hour and
  clamping the TOTAL let a restful morning refund an afternoon workout: measured, a 20-set session
  was erased completely (headline 91 = charge0) while the curve, which caps hour by hour, said 84.
  The headline now walks hours with the same rule. The training hour is also never a rest hour
  however still the phone was — it sits in a locker recording ~0 steps.
- **`sessionDrain()` is the ONE workout-drain formula.** The headline and the 24h curve each had
  their own copy; moving the headline to `4 + 0.6/set` while the curve kept `6 + 0.9/set` made the
  chart dive to ~10 under a headline reading 23 — visible in Mo's screenshot, and `sim_bbmatch`
  missed it because its fixture sits at 2am where the last curve point is in the recharge phase,
  not the drain phase. `sim_bbrest` covers the afternoon case: the last drain point must equal the
  headline exactly.
- **44pt HIT AREAS COME FROM A PSEUDO-ELEMENT, NOT FROM RESIZING.** `.seshd-hit` / `.seshd-hit-y`
  (in the injected stylesheet) centre an invisible `::after` of `max(100%, 44px)` on a control, so
  the touch region grows and nothing renders differently. This exists because a set row already
  fits weight, reps, set type, RPE and the done tick across 428px — the tick was 32x32 and the
  steppers 25px tall, and neither could grow visually. Use `-y` for controls packed side by side
  (the +/- steppers): a square halo would overlap the neighbour, and in an overlap the later
  element in DOM order wins. **The hazard is a halo covering a NEIGHBOUR's centre** — that control
  becomes untappable with nothing looking wrong; `build/tap_audit.mjs` checks for it.
- **`build/tap_audit.mjs` MUST HIT-TEST, NOT MEASURE BOXES.** Its first version read
  `getBoundingClientRect`, which cannot see a pseudo-element — it reported the same 81 failures
  before AND after the fix landed. It probes with `elementFromPoint` now.
- **ACTIVITY NEVER EXPIRES — it stays until the person removes it** (Mo, Aug 8). It is DERIVED
  from posts on every render; there is no notifications table. So "remove this one" stores a key
  per hidden row (`seshd_dismissed_activity`), and because the events never age out that map must
  be capped by COUNT, never pruned by age — ageing it resurrects rows the user deliberately
  cleared. The badge count and the list must window identically (they didn't: the count looked
  back 30 days while the list showed everything, so the badge could read 0 above a screenful).
  Three more traps found by audit, all now fixed and worth knowing: **a persisted COUNT needs a
  one-time re-baseline when what it counts changes** (`seenActivityCount` was written under the
  windowed build, so removing the window gave every existing user a phantom badge on first
  launch); a **dismiss key must identify exactly one row** (kudos carry no timestamp of their own,
  so keying them on `post.createdAt` both collided for two kudos on one post and resurrected on a
  millisecond re-serialisation — key on post+actor); and **"Show N hidden" must restore the N it
  names**, not the whole map. Sim: `pw_activity`.
- **ACTIVITY IS DERIVED FROM `store.posts`, WHICH IS THE FEED — a global, paginated list.** The
  feed query is the newest 30 posts across EVERYONE and `loadFeed` replaces the array wholesale,
  so your own older posts fall off it the moment a few other people post, and every activity row
  derived from them vanishes. Mo saw two old items appear and then disappear on refresh: they were
  there only because opening your own profile fetches `posts?user_id=eq.me` and merges them in.
  `loadFeed` now fetches your own posts alongside the FIRST page (offset 0 only) and merges by id.
  Anything derived from "my posts" must not depend on feed pagination.
- **A PUSHED SCREEN MUST BE AN OVERLAY, NOT A PSEUDO-TAB.** Activity was rendered as
  `tab === "activity"` inside the 3-panel swipe track, which only mounts the current tab — so an
  edge-swipe-back dragged it off over bare app background and the whole gesture was a black
  screen. `showMessages`/`chatPeerId` were already the right pattern: an `position:absolute;
  inset:0; zIndex:40` overlay with `data-no-tab-swipe`, wrapping `EdgeSwipeBack`. The tab
  underneath is never unmounted, so it shows through the gesture. It also deletes the
  "which tab do I go back to" state entirely — and with it the trap where tapping the entry point
  again made Back a no-op, because the overlay covers that button. Sim: `pw_activity` §2 and §6.
- **`page.mouse` DOES NOT FIRE TOUCH HANDLERS.** A swipe check written with `page.mouse.down/move`
  reported success against a screenshot of a screen that had not moved at all. Dispatch real
  `TouchEvent`s (see `pw_swipeback` / `pw_activity` for the helper) AND assert the drag engaged —
  `EdgeSwipeBack` writes its transform straight onto its node, so check for a `translateX(>100px)`
  before asserting anything about what is revealed underneath.
- **`group_id=in.(…)&order=…&limit=N` RETURNS N ROWS ACROSS ALL THE GROUPS, NOT N PER GROUP.** The
  unread-dot query did this and one chatty group ate the entire budget — 200 posts in one group
  and a genuine unread post in another produced one dot, not two. PostgREST has no per-group
  ordering, so it is a hard ceiling: query per group with `limit=1`. And **filter ids to real
  UUIDs first** — `createGroup` puts a local `uid()` in the store before the insert returns, and
  splicing that into an `in.()` on a uuid column makes PostgREST reject the WHOLE query (22P02),
  which the catch swallowed and every group silently lost its dot.
- **A STOLEN TAP IS STOLEN FROM THE EDGE, SO NEVER PROBE ONLY THE CENTRE.** The steal check
  originally tested each control's centre point and reported a confident "zero found" while the
  exercise overflow menu's square halo was covering the right 2px of the rest-time picker — an
  audit proved it by CLICKING inside the picker's own box and getting the overflow menu. A halo
  eats a neighbour from the outside in, so the centre is the last thing it takes. The check grids
  9x9 over each control's box now and reports the percentage covered. Two fixture lessons from the same tool: bound BOTH axes when deciding
  what is on-screen (checking only top/bottom reported nine horizontally-scrolled filter chips as
  "stolen"), and a `.replace()`-based source edit must assert the string actually CHANGED — one
  className insertion silently no-opped because the matched text didn't contain the `<button` tag.
- **Selection and the long-press callout have been off app-wide for ages** — the injected
  stylesheet's `* { -webkit-touch-callout: none; user-select: none }` near its top, with
  `input, textarea, select` re-enabling both. A later commit added a `body` rule plus a tag list
  doing exactly the same thing ~80 lines below it; an audit showed the whole block was dead and it
  was removed. **Before "fixing" a native-feel tell, grep the stylesheet for it** — that one
  shipped with a stated premise that was already false. Links were the one genuine gap: the
  tap-highlight rule covers `button` and `[role="button"]`, not `a`.
- **★ A VERTICALLY-CENTRED FIXED-HEIGHT CONTAINER IS A *MOVING* LAYOUT THE MOMENT THE VIEWPORT CAN
  RESIZE — AND THE iOS KEYBOARD RESIZES IT.** Mo: "feels like it's still laggy, screen moves up a
  bit to adjust about 1 sec after clicking one of the type-in boxes." Nothing was slow. Capacitor's
  default iOS keyboard resize mode is `native`, which SHRINKS the whole webview when the keyboard
  opens; `AuthScreen`'s form is `height:100dvh` with its inner wrapper centred via `margin:"auto 0"`
  (that centring is itself load-bearing — see the comment there — it's what lets a short form centre
  while a tall one still scrolls to both edges). So the keyboard opening re-ran the centring against
  a shorter box and the whole form visibly drifted upward **a measured 84px at 390×844**, arriving
  a beat after the tap because it waits on the keyboard's own animation. Reads exactly like lag; is
  actually a layout recomputation. Fix: a `typing` state (bubbling `onFocus`/`onBlur` on the scroll
  container) swaps the wrapper to `margin:"0"` while any input is focused, so there is no `auto`
  margin left to recompute — and as a bonus it lifts the lower fields clear of the keyboard. The
  `onBlur` handler MUST defer through `requestAnimationFrame` and re-check `document.activeElement`:
  moving between two fields fires blur BEFORE the next focus, so reacting immediately drops `typing`
  for one frame and bounces the layout on every field change. **Device-only and invisible to the
  whole battery** — headless Chromium has no software keyboard, so all 50 sims and 48 Playwright
  suites passed both before and after. Mo's screen recording caught it; that is the SECOND bug in
  one night found that way (see the keyboard-dismiss entry below), which is the real lesson: for
  anything involving the software keyboard, a device recording outranks the entire test suite.
  Focus/blur IS testable headlessly though — `pw_authkeyboard`-style checks can pin the margin
  swap (unfocused 84px → focused 0px → back to 84px on blur) even when the keyboard itself can't be.
- **★ THE KEYBOARD-DRIFT SWEEP, AND THE HONEST LIMIT OF THE WEB-SIDE FIX.** After the AuthScreen
  drift was fixed, a cold-context sweep of every real `<input>` in the app (~56 of them) found the
  same class on four more screens, ranked by who reaches them: **`Onboarding`'s age step** (178px,
  the largest, and on EVERY new signup including App Review), **Edit Profile** (156px),
  **`NewPasswordScreen`** (which had all three problems at once — centred, no scroll container at
  all, and no `boxSizing` — on the one screen a user MUST type on to finish account recovery), plus
  the `boxSizing` latents on the **Body Battery sheet** (clips its own title/score when tall — the
  exact failure its `maxHeight` exists to prevent), **`PublicProfileView`** (reachable PRE-LOGIN via
  a shared `/u/` link) and the ErrorBoundary. All fixed. **`src/App.css` was DELETED in the same
  pass**: nothing imported it, yet it held the repo's only `box-sizing:border-box` rule, so anyone
  grepping would conclude a global reset existed — plausibly how this whole class survived so long.
  **What the fix can and cannot do, measured rather than assumed:** on a screen whose content
  OVERFLOWS the shrunken box, `margin:auto 0` collapses to 0 by itself and the pin is a genuine
  no-op — nothing moves. On a screen whose content still FITS (the onboarding age step), the
  content must go somewhere when the webview loses ~340px, so a residual ~29px shift remains and
  **top-pinning cannot remove it** — it only makes the resting position predictable and guarantees
  the field clears the keyboard. Switching `justifyContent` instead of using an auto-margin wrapper
  measured *worse* (34px) and reintroduces the documented "centring flex parent that is ALSO the
  scroll container clips the overflowing edge" bug — use the wrapper. **The only thing that removes
  the movement entirely is native**: `Keyboard.resize` in `capacitor.config.json` (unset here, so
  iOS defaults to `native`, which physically shrinks the webview). `resize:"none"` stops the resize
  app-wide — but it is NOT OTA-able, changes keyboard behaviour on every screen at once, and cannot
  be verified in this repo's battery at all (no software keyboard in jsdom or headless Chromium),
  so it was deliberately NOT taken hours before an App Store submission. Test it on device
  deliberately, with the scroll containers that now exist on the auth/onboarding/reset screens as
  the safety net, before considering it.
- **★ WHEN YOU REPLACE A MECHANISM, DELETE EVERY CALL SITE OF THE OLD ONE — A SURVIVOR WILL FIGHT
  THE NEW ONE, AND NO TEST IN THIS BATTERY CAN SEE IT.** "Swipe down to dismiss the keyboard" was
  first built as `onScroll={blurIfTextInput}`, then correctly rebuilt as `useSwipeDismiss` — a
  touch-DISTANCE hook that only fires on a real finger drag (its own comment says it exists because
  the scroll version didn't work). The rebuild added the hook to all four call sites and **left the
  old `onScroll` prop sitting right beside it on every one of them.** `onScroll` fires on ANY
  scroll, including the one WKWebView performs ITSELF to bring a focused input above the keyboard —
  so on the sign-up form, tapping "Full name" opened the keyboard, iOS scrolled the field into
  view, that scroll blurred the input, and **the keyboard slammed shut about a second after opening
  with no gesture from the user at all.** Mo reported it as two things ("doesn't feel smooth" and
  "the keyboard instantly disappears on its own"); it was one bug — the hard layout snap when the
  keyboard closes IS the un-smoothness. Invisible to the whole battery: 50 sims and 48 Playwright
  suites all passed on the broken build, because jsdom has no keyboard and Chromium's headless
  viewport never performs the focus-scroll that triggers it. **A screen recording from a real device
  found it in eight seconds.** The fix is `{...swipeDismiss}` alone at all four sites, and
  `blurIfTextInput`'s own definition now carries a "never wire this to onScroll" warning. Two
  standing lessons: grep for the OLD mechanism's call sites when you land a replacement (the
  duplicated-formula rule in this file, applied to event handlers); and **for anything involving the
  software keyboard, a device recording outranks the entire test suite** — the battery cannot
  reproduce a keyboard at all.
  **★ QUANTIFIED, Sep 3-4: `Keyboard.resize:"none"` was shipped THREE TIMES and the full battery
  passed on all three, including the two that were badly wrong** — the version that buried the
  Send-feedback and Edit-Profile fields, and the version that buried TWENTY inputs in a live
  workout. Green is not evidence here; it is the absence of a keyboard. What actually caught each
  failure, in order: a cold-context audit reading the plugin's own Objective-C source, and Mo's
  phone. **A guard for a native-event-driven layout must SIMULATE the event** (set `--seshd-kb`
  exactly as the plugin does) **and must drive the real code path** — the first focus shim read a
  JS variable only the native listener set, so it was inert by construction and its guard measured
  a mechanism that could never run. One source of truth, simulated the same way the OS supplies it.
- **NO BACKTICKS IN THE INJECTED STYLESHEET'S COMMENTS.** The whole thing is one template literal,
  so a backtick in a CSS comment terminates it and the build dies with a syntax error pointing at
  the next word. This has broken the build twice, both times while writing a comment ABOUT the
  CSS.
- **Tap targets are NOT an App Store rejection risk.** 44pt is a HIG guideline; review rejects for
  crashes, broken flows, missing account deletion (present here), missing privacy policy, and UGC
  without report/block (present). Treat tap-target work as usability, not compliance.
- **A tall BOTTOM sheet pushes its own header off the TOP.** `align-items:flex-end` with a child
  taller than the viewport clips the top — the Body Battery sheet's title and score ended up behind
  the clock once steps/energy/HRV/RHR were added to it. Cap the sheet
  (`maxHeight: calc(100dvh - env(safe-area-inset-top) - 10px)`) and give it `overflow-y:auto` +
  `overscroll-behavior:contain`; fix the SHEET, never the content. Same family as the
  `alignItems:center` note below. Sim: `pw_bbsheet`.
- **★ AN APP STORE REJECTION, AND THE FIX THAT ACTUALLY MATTERED WASN'T THE ONE THAT LOOKED LIKE
  THE ROOT CAUSE (Aug 25 2026).** Apple rejected under Guideline 2.1(a): a reviewer on an iPad Air
  11" (M3), iPadOS 26.6, couldn't scroll the sign-up form far enough to reach the sign-in/sign-up
  toggle link (only at the bottom of the scrollable content then). First fix: added the toggle to
  the header row too, ABOVE the scroll container, so it's reachable no matter what the scrollable
  area does. Investigating further, found `AuthScreen`'s form container had `height:"100dvh"` PLUS
  padding with no `boxSizing` set — and this app has NO global `box-sizing:border-box` reset
  anywhere (checked: `src/index.css` has none; the only `box-sizing` in the repo is in
  `src/App.css`, which nothing imports — dead file). With the browser's content-box default,
  `height:100dvh` sets the CONTENT height and padding is added ON TOP, so the container's true
  rendered height was always `100dvh + its own padding`, permanently overflowing the real viewport.
  This looked like a clean explanation and got documented as "the actual root cause" — **which an
  independent audit then disproved**: reverting just the boxSizing fix and hit-testing with
  `elementFromPoint` (not `getBoundingClientRect`, which was what the first pass used and which
  quietly overclaimed) showed the extra padding sat entirely BELOW the last element at every
  viewport tested — not clipping it. The real mechanism: with the on-screen keyboard open (as it
  would be after tapping any field), the scroll container's measured `maxScroll` was **0** at real
  iPad dimensions, even though the toggle sat below the visible area under the keyboard — the
  browser saw nothing to scroll. A scroll-based reachability guarantee cannot survive that; a
  control that isn't scroll-gated at all (the header toggle, fix #1) can. **The boxSizing fix is
  still real and still correct** — content-box + padding + a hard height IS a live bug, worth
  keeping — it just wasn't the rejection's cause, and the same pattern was found on the WELCOME
  screen too (`minHeight:100dvh` + ~82px padding, measured 82px overflow at every size, clipped by
  `#root{overflow:hidden}` — the only reason it ever scrolled at all was two decorative gradient
  blobs accidentally inflating `scrollHeight`; fixed the same way). **Two lessons, not one: (1) a
  scroll/keyboard-shaped bug needs a fix that doesn't depend on scroll or keyboard state working
  correctly, not just a better scroll container; (2) `getBoundingClientRect` math can look like
  proof and still be wrong — `elementFromPoint` hit-testing is what actually confirmed both the
  bug and the fix here, and is worth reaching for before calling something "root cause."** Grep
  `height:"100dvh"` / `height:"100vh"` for other fixed-height-plus-padding, no-boxSizing instances
  before assuming this is fully swept — a partial audit found several more (`NewPasswordScreen`,
  `PublicProfileView`, the ErrorBoundary, the Body Battery sheet's panel) that are latent today only
  because their content isn't yet tall enough to reach the clipped edge.
  **The standing guard is `pw_authreach`** — added Aug 26, because for a day the fix for a
  REJECTION-causing bug had nothing protecting it, which is exactly how one gets reintroduced by an
  unrelated layout change. It hit-tests the header toggle at four viewports (iPhone, iPad portrait,
  and two cramped sizes standing in for the keyboard eating the lower half) and asserts three
  things: the toggle is on screen **with no scrolling performed at all** (a check that scrolls first
  would pass on the very build Apple rejected), it is hit-testable rather than merely on-screen
  (`elementFromPoint`, never `getBoundingClientRect` — see above for why rect math already lied once
  here), and tapping it actually switches mode. Red-proofed by deleting the header toggle and
  rebuilding: 20 failures, including "tapping it switches to sign-in" failing with the heading still
  reading "Create your account" — the user stuck on the form, which IS the rejection. Its
  "form actually rendered" checks stayed green throughout, which is what distinguishes a real
  failure from a broken fixture.
- **A fullscreen overlay owns the status-bar area itself** — it's anchored at `top:0` over the
  app's own top bar, so it needs `calc(env(safe-area-inset-top) + Npx)` on its header or the title
  and buttons sit under the clock/battery. `ProgramDetailView`, `ProgramBuilder` and
  `DayPreviewModal` all shipped without it (their reorder modals had it, which is why only the
  screen behind looked wrong). Check this on every new `position:fixed; inset:0` screen.
- **The guest→account migration must be idempotent, and `seshd_guest` is cleared LAST.** It POSTed
  every local session with no id, so each run inserted fresh copies — and the flag only clears
  after dozens of awaited requests, so any interruption re-migrated everything next launch. Mo's
  account reached **202 rows for 55 workouts**. Nothing looked broken because `loadUserData` keys
  history by ROW ID: every copy survived into the local store and inflated volume, streaks, the
  workout count, Wrapped and Body Battery's training drain ~3.7×. It now sends the session's own id
  (minting a UUID for legacy short `uid()` keys and writing it back to the store so a retry reuses
  it) and upserts `on_conflict=id`. Sim: `sim_guestmigrate`. The duplicates identify themselves by
  `created_at` at exactly midnight UTC — the old code used `new Date(date)`, which is also the
  previous EVENING for anyone west of Greenwich; it's noon local now.
- **Anything written OUT of the app must be idempotent per session id.** A workout can be finished
  more than once on purpose — "Undo finish & edit" then finish again — and a glitched finish gets
  retried. `workout_history` handles this by reusing the sid so the row upserts; the Apple Health
  calorie write did NOT, so the Move ring got the session twice (external data, permanent, not ours
  to clean up). `writeWorkoutToHealth` now guards on the sid via `seshd_health_written`, persisted
  (a retry can follow a reload) and marked BEFORE the await (two concurrent finishes).
- **The tell for a double-count is a SUM.** When sweeping, the reads that take a median or the most
  recent sample (HRV, resting HR) can't be inflated by duplicates — only the ones that add things
  up. Steps, active energy, sleep minutes and workout volume were all wrong; the medians were fine.
- **HealthKit sample reads are NOT deduplicated.** `readSamples` uses `HKSampleQuery`, which returns
  every source's samples — an iPhone and an Apple Watch both record steps/energy for the same walk,
  and multiple apps can write sleep for the same night. Apple's `HKStatisticsQuery` merges by source
  priority; this doesn't. Summing raw samples double-counts. Use `dominantSource()` for cumulative
  quantities (keeps the single most complete source) and union-of-intervals for durations (see
  `pickSleepBlock`). Both bugs shipped: ~2× steps, and one 8h night reported as 16h.
- **Gesture perf pattern (house style — follow this for any NEW drag/swipe code):** don't call `setState` on every `touchmove`/`mousemove` frame, it re-renders the whole screen per frame. Instead: call `setState` exactly once on the first frame that crosses a real threshold (flips the CSS `transition` off via a render and mounts/reveals anything needed), then every later frame writes directly to a ref'd DOM node's `.style` (transform/opacity/height/etc), then on gesture end read the **live ref value** (not the possibly-stale state var) to decide the outcome and commit it back via one final `setState`. Used in `PullToRefresh`, `SetRow`, `StoryViewer`, `InsightCards`, `ProfileScreen`'s cover-drag, and the feed/tab-swipe in `AppInner`. Two traps this pattern has actually hit: (1) if the final reset `setState` value is ever equal (via `Object.is`) to the last value React already committed, React skips the DOM write and a directly-ref-written style gets stuck — make sure the first-frame commit is always meaningfully non-rest so the final reset always differs (see `StoryViewer`'s `settleBack()` helper for the case where it doesn't); (2) **mouse drags need `window`-level `mousemove`/`mouseup` listeners, not element-level ones** — `onMouseMove`/`onMouseUp` JSX props only fire while the cursor is physically over that element, so a drag that exits a small drop target before the button is released would silently freeze state at the first frame (this happened to the cover-photo drag; fixed by adding/removing `window.addEventListener` pairs in the start/end handlers instead).
- **A drag inside a full-screen takeover must not reach the tab swipe** — `handleSwipeStart` bails
  on `[data-fullscreen-overlay]`, and every full-screen `position:fixed` overlay carries that
  attribute. This isn't about switching tabs by accident: those overlays are `position:fixed`
  inside the TRACK, so the moment the track takes a transform they resolve against it and `right:0`
  means the right edge of the 3-panel track — the overlay stretches to three screen widths and the
  whole app appears to zoom in and slide away. Mo hit exactly that dragging to reorder an exercise.
  Tag any new full-screen overlay with `data-fullscreen-overlay="true"`.
- **A portal is still "inside" you for EVENTS.** React bubbles synthetic events along the COMPONENT
  tree, not the DOM tree, so a touch inside a modal portaled to `document.body` still reaches the
  handlers of whatever rendered it. Dragging the followers list pulled the profile behind it to
  refresh for exactly this reason. `PullToRefresh` now ignores any touch whose target isn't a real
  DOM descendant of its own scroller (`el.contains(e.target)`), which covers every portaled overlay
  at once — don't fix these one modal at a time.
- **A sim that reads the wall clock must pass at every hour.** `sim_bbgate` asserted a recharge at
  "yesterday 10pm", which drops off the back of the rolling 24h window once the clock passes 22:00,
  and at "today 4am", which hasn't happened yet if you run it at 2am. It went red overnight on
  code that was fine. Loop a clock-dependent sim over all 24 hours before trusting it:
  `for h in $(seq 0 23); do TZ=<zone whose local hour is $h> node build/sim_x.mjs; done`.
- **Any `position:fixed` overlay rendered inside the tab-swipe track MUST `createPortal` to
  `document.body`.** The track's CSS transform creates a containing block (very visibly on iOS),
  so "fixed" elements get positioned/clipped inside the scrolling panel — the rest timer shipped
  as a broken clipped band this way, and the followers/following sheet shipped with its `inset:0`
  backdrop starting 56px down (below the top bar) and ending 56px short, so the profile showed
  through under the list and still scrolled. Every other overlay in ProfileScreen was portaled;
  that one was missed. `will-change: transform` creates the same containing block as an actual
  transform, so an EdgeSwipeBack panel traps fixed children too. Already-portaled precedents:
  NumberPad, Edit Profile modal, Close Friends picker, share sheet, rest timer (modal + mini bar),
  followers/following sheet, the profile overlay itself.
- **ProfileScreen's body-scroll-lock effect is a NO-OP — don't add to it.** AppInner pins
  `body { overflow:hidden; position:fixed }` for the app's whole lifetime, so the body was never
  scrollable and the effect's saved `prev` is always already `hidden`. Scrolling happens in inner
  containers. When content bleeds through an overlay, fix the OVERLAY (cover the full viewport,
  portal it out of the track) — adding another flag to that list does nothing.
- **State is stale inside touch handlers / setTimeout.** Use refs (`useRef`) as the source of truth for values read inside `onTouchEnd` etc.
- **Hooks must stay above the component's early returns** (`if (profileUserId) return ...`, etc.) or you get "rendered more hooks than previous render".
- **Windows CRLF** can make git report "nothing to commit" even when the file changed.
- **Body maps** (`BODYMAP_MALE`, `BODYMAP_FEMALE`): minified JSON path data. Always `JSON.parse` to inspect — never grep. Female map regions must scale uniformly to preserve anatomy.
- **Two post tables:** `posts` (main personal feed + stories, `type:"story"` <24h = story ring) and `group_posts` (group feed). Don't confuse them.
- Destructive confirms use the in-app `confirmAction({...})` / `ConfirmHost` sheet — **never `window.confirm`** (ugly on iOS).
- Memory/safety: never reduce the app's own safety behavior; this is a consumer fitness app.

## Current state / roadmap (as of last session)

**★★★ THE DESIGN-CRITIQUE ERA (Aug 17, 2026) — an outside eye on the look, and one number Mo could
see was wrong.** Bundles `2026-08-01u` → `2026-08-02a`. Battery is **47 sims + 42 Playwright
suites**, all green. What shipped:

- **A design critique and an accessibility review were run as cold-context agents against real
  screenshots of the running app** (not against the source). The accessibility pass found **8 real
  WCAG AA contrast failures on real 9–13px text** and **7 unlabeled icon-only buttons** — all fixed,
  and both are now standing checks inside `sim_a11y`. The design pass named three "generic AI"
  tells; Mo picked two to fix (the three-screens-one-empty-state-template problem, and the
  geometry) and **explicitly parked the third — containment / fewer rounded cards — as "we need to
  talk more about it after"**. Don't start that one unprompted.
- **The "57 PRs this week" bug**, which Mo caught by reading the screen. Two independent lifetime
  counters under a "THIS WEEK" heading, plus a `personal_records.updated_at` column that PostgREST's
  merge-duplicates upsert had never once touched. See the ★ convention above; it needed a DB trigger
  and a backfill, not just a client fix.
- **The `TYPE` and `RADIUS` scales** — 48 half-pixel font sizes snapped to integers, three arbitrary
  card radii retired. Deliberately narrow; see the convention above for what was left alone and why.
- **The plate colours**, which turned out to be a correctness bug wearing a cosmetic hat. Mo asked
  for 45 lb blue / 35 yellow / 25 green — the actual IWF/IPF competition code — and the map turned
  out to be keyed on the plate NUMBER alone while serving both unit systems, so two kg plates
  rendered in identical colours and the legend beside them was false. See the two ★ conventions
  above; the yellow then failed light-theme contrast and needed a rim rather than a darker yellow.
- **The lesson of the era: measure the design before critiquing it.** My own first pass reported
  "everything is the same large radius" from memory. Measurement found the exact opposite —
  26 distinct radii, i.e. arbitrariness — and low containment counts on the screens I had called
  over-contained. Two of the three findings I would have acted on were wrong.

**★★★ THE PRE-SUBMISSION ERA (Aug 12–16, 2026) — polish, then three rounds of "what else shipped
dead?".** Bundles `2026-08-01d` → `2026-08-01t`. Battery is **44 sims + 39 Playwright suites**, all
green. The pattern of this fortnight: the visible work was cosmetic, and every audit that followed
it found something that had NEVER WORKED rather than something newly broken.

- **Three features were dead on arrival, found by three different checks.** `PROGRAM_TEMPLATES` was
  deleted as collateral damage and its three references left behind — read at the top of the
  `Onboarding` component body, so **every new signup got the error boundary for twelve days**.
  `todayMs` was read in `buildCoachContext` but declared in a different function, so the **Weekly
  Review had never once run**. `showGroupShare`'s picker sheet, fast path and Back button all
  existed and **nothing in any commit could open it**. The standing checks are now `sim_undef`
  (+`undef_scan`) and `sim_deadui` (+`deadui_scan`); run both after deleting anything.
- **The persistence sweep.** The onboarding starter program and import-by-code both wrote locally
  and never reached the server — see the ★ convention above. All 28 `loadUserData` keys audited;
  `pw_persistence` and `pw_journey` are the standing checks. `pw_journey` is the first test in the
  repo that walks the app as a BRAND-NEW USER, which is why three bugs on that path had survived a
  suite of thirty.
- **The `<Sheet>` migration.** Two of nineteen bottom sheets animated in, none animated out. All
  nineteen go through `<Sheet>` now with `SHEET_MS` and the new `EASE_EXIT`. The migration itself
  shipped four regressions, all "close path still going through the old local state".
- **Device-reported fixes**: hold-to-reorder (`touch-action:none` on the drag handle — the one
  iOS-only bug in the batch, confirmed fixed on device); the number pad slides instead of blinking,
  gained a keyboard-dismiss key and moved both steppers under the thumb; the date-key bug that read
  every session a day early west of Greenwich; heart rate surfaced beyond the History tab; one-tap
  groups-only sharing from the Finish modal.
- **Aug 16, the last two commits** (audited separately): the bottom nav is visible during a workout
  again — the tab swipe was the only way out and it silently refuses to start over 61% of that
  screen; the top-left control is **Discard** and confirms first; and a workout post can carry ONE
  optional photo, rendered above the card, with groups-only shares routed to the private bucket.
- **`@capacitor/keyboard` is WIRED IN CODE** (package.json + a boot call) rather than being an edit
  for Mo to make on the day. It still needs `npm install` + `npx cap sync ios` on the Mac. See
  `submission-day-guide.md`; note the iOS project is **SPM, not CocoaPods**.
- **Not submitted yet.** Mo reached step 4 of the Mac checklist. The archived TestFlight build
  predates everything in this era, so it must be rebuilt before submission.

**★★★ THE HEALTH-ENGINE HARDENING ERA (Aug 3–7, 2026) — the recovery/Body-Battery maths got four
consecutive rounds of audit, and the pattern worth remembering is that MY OWN FIXES were the
biggest source of new bugs.** Bundles `2026-07-30l` → `2026-07-31m`. Battery is **41 sims + 21
Playwright suites**, all green. What shipped, and what it cost:

- **Round 1: four recovery-INPUT bugs** (read cap truncating a night, resting HR read as one raw
  sample, the illness signal reading the OLDEST row, an all-nighter inheriting the previous night).
- **Round 2: the HRV baseline contained the night it was scoring**, weighted nights by sample
  count, had a 22:00 cliff, and let one 0.25-weight signal score 100%. Fixed — and three
  cold-context audits then found FOUR new bugs in that fix: contiguous blocks assumed dense
  samples (an Apple Watch writes a handful of rows a night, hours apart, so the cliff was never
  actually fixed), the baseline cutoff was a timestamp not a key, "no overnight samples today"
  fired on one stray sample in 60 days, and a flat `min(score, 0.75)` made 7h/8h/9h identical.
- **Round 3: the daytime-HRV fallback I added in round 2 was DELETED**, not patched. An audit
  showed it failed four ways and every one flattered: it discarded a genuinely wrecked night in
  favour of yesterday's afternoon, its pool grew all day so one ordinary reading walked the score
  "Ready" → "Take it easy" → "Ready" between 08:30 and 15:30, a 09:15 lie-in reading counted as
  daytime and became the best score of the day, and all morning it served yesterday as today. The
  bug it was built for (a missing HRV RAISING the score) was already fixed properly by the
  typical-HRV ceiling in `recoveryScoreFrom`, so it bought nothing.
- **Round 4: six Body Battery bugs**, the worst pre-existing and firing EVERY night — pre-dawn the
  chart ended on a constant while the headline kept draining, and the endpoint pin drew the
  26-point difference across ~6px. `sim_bbcliff` had explicitly EXEMPTED pre-dawn on a stated basis
  that was factually wrong.
- **Mo found three bugs by looking at numbers and saying "that doesn't feel right"**: a 60-day
  sparkline read as 24h, resting HR blending two days, and 100/100 being too easy. That is a better
  hit rate than any sweep in this era — take those reports seriously and measure them.
- **The lime pass**: `C.accent` was the third most-used token in the file (283 refs vs 32 for
  `C.green`). Filled controls, selected chips and small-caps labels went neutral; volt is reserved
  for PRs, progress, the muscle map and the streak. Live workout 30 accented elements → 12,
  exercise picker 27 → 3, whole app 252 → 164. Tool: `build/accent_audit.mjs` (walks 13 screens and
  inventories every element actually painted in the accent). New `primary`/`onPrimary` tokens.
- **Round 5: the THIRD flat ceiling — the curve's per-hour activity clamp** (`2026-07-31j`). Mo:
  "there's athletes that use tracking watches and they'd get way more in an hour and I'd like it
  to be right." It had been recorded as a known-open divergence; it is closed. Both sides share
  `activityRawSinceWake` now, the headline's rest walk stopped smearing the day's activity across
  the waking span, and headline-vs-curve agreement on athlete fixtures went from 8–16 points to 1
  — the same as an ordinary day. `sim_stepscale` §4b asserts it directly and goes red on the old
  code. Two audit lessons in the Conventions list came out of this one.
- **Round 6: the round-5 fix shipped a FLAT SCALE of its own** (`2026-07-31k`). Bounding activity
  to `[wake, now]` unified the two models by discarding every step taken before an ESTIMATED
  07:00 anchor — 6.5k and 106.5k step days both read 71. Two cold-context Opus audits found it,
  plus three smaller ones in the same commit (the window returned null all pre-dawn, a
  non-numeric bucket key bypassed the guard, and the curve lost its workout damp). Fixed by making
  the anchor honest rather than the window wider. The same audits found `sim_stepscale` §4b's
  baseline hour was switching off `restfulHourRecharge`, hiding half of round 5 from its own test.
- **Round 7: the sleep-window trust test, and the health engine is CLOSED** (`2026-07-31l`). The
  two models validated the same field differently, so a corrupt window (a merged nap persisted as
  "7am → 8pm") sent them to different anchors — 21 points apart, headline flattering. One
  `trustedSleepWindow()` now. Mo's call after this: stop here. Six of seven rounds found real
  bugs, but rounds 5-6 were fixing regressions from rounds 4-5, and the area is being polished for
  an audience of a few testers. **Process change agreed: for anything touching the health maths,
  run the cold-context audit BEFORE publishing the bundle.** Round 6's flat scale was live on Mo's
  phone for about an hour because the order was publish → audit → republish.
- **Round 8: auditing round 7 found it had regressed broken sleepers** (`2026-07-31m`). The span
  rule cannot tell a merged window from a fragmented night, so tightening the headline onto the
  curve's checks threw away real windows for day sleepers. Slack 3h → 4h plus a 12h episode
  ceiling. Four smaller ones with it (empty activity window read as unknown rather than zero,
  string `sleepHours` concatenating, falsy `sleepHours` skipping the check, and the rest walk
  snapped to UTC hour boundaries — a 2-point error in every sub-hour-offset timezone). **And the
  round-7 sim was half-vacuous**: see the fallback-value convention above.
- **Also**: the two flat caps and the recovery top end (see Conventions), the strength-chart
  points, the post header + `PRTag` + set ledger, `dateKeyOf` consolidation, and `readRecovery`
  split into a device-only wrapper plus the testable `readRecoveryFrom(H, now)`.

**★★★ OTA ERA — DEVICE FEEDBACK SHIPS SAME-DAY, NO MAC (July 29, 2026).** OTA is live and proven:
six bundles published in one session (`2026-07-29a` → `f`), each reaching Mo's phone after two
relaunches. Nothing this session needed a Mac. Shipped, newest last:
- **Body Battery sleep window** — Mo saw "bed 7am, up 8pm". HealthKit returns per-stage sleep
  fragments, and the old rule kept everything ending within 14h of the newest end then took
  min(start)/max(end), so an evening nap merged with the tail of last night into a window
  describing neither. `pickSleepBlock()` groups into contiguous blocks (≤60min gap = a brief wake)
  and takes the most recent real sleep; night shift still works. The chart also rejects an
  already-persisted bad window by cross-checking span against reported sleep hours.
- **☀️ wake marker** beside the 💤, so the green stretch reads as a band and a wrong window is
  visible instead of inferred.
- **Tab-swipe replay fix** — a half-swipe that changed nothing replayed the screen's slide-in (see
  the CSS-animation convention above).
- **Hold-to-read on every progress chart** (`ExerciseVolumeChart`, so strength score + exercise
  progress + body-log all got it); all three data sources now carry a real `date`.
- **Progressive overload rewritten** — and note `parseRepRange` couldn't parse `"4×8-12"`, the
  format program days actually use, so double progression had NEVER run for a program workout.
  Now trend-aware (stall → deload, requires a rep range), load-scaled increments (~2.5%, snapped to
  a real plate), and RPE-aware (no loading a grinder; double jump at RPE ≤6.5).
- **Steps + active energy surfaced** in the Body Battery sheet only — the app is not a step
  tracker, but these steer the drain curve and the bedtime gate, and were invisible while ~2× wrong.
- **Two audit rounds + an app-wide sweep** for the bug classes, not just the instances. Found:
  accessory deload false-positive, duplicate-source step double-count, warmups inflating volume on
  every screen but the finish summary, and duplicate Apple Health calorie writes. All four are in
  the Conventions list above as rules.
**Sim battery was 20 and green at the end of that era — `node build/run_sims.mjs`.** New that session: `sim_sleepblock`,
`sim_swipenoop`, `sim_chartscrub`, `sim_overload`, `sim_stepsbox`, `sim_dupsource`,
`sim_doublecount`, `sim_setswipe`, `sim_profilehdr`, `sim_usernameauth`, `sim_progsets`,
`sim_authhash`, plus `bodymap_tip`/`bodymap_full` checkers.
**Two Playwright runs are NOT in `run_sims.mjs` — run them by hand for any program-editor change**
(dist server on :8199, see the recipe above):
- `build/pw_reorder.mjs` — the worked example for **dnd-kit**. Drag-and-drop needs real pointer
  events, so jsdom can't test a reorder at all. Seeds a program, opens the day editor, drags a row,
  and asserts the reorder list, the editor's own fields, the set steppers and the persisted store
  all agree.
- `build/pw_addex.mjs` — the "+ ADD EXERCISE" contract (typing adds nothing, the dropdown filters,
  a pick or Enter commits once, the box clears).

**★★★ FIRST-OTA + POLISH ERA (July 23–28, 2026) — the week OTA started carrying real work, and
the look-and-feel pass.** Bundles `2026-07-25a` → `2026-07-28d`. Shipped, newest last:
- **PR history had NEVER synced** — `WorkoutTracker` named `isGuest` without receiving it, so a
  swallowed ReferenceError killed both the `pr_events` and `hr_summary` writes. Wrapped read
  "0 PRs" for weeks that had real ones (confirmed against live data: last PR event June 29 despite
  10 exercises beating their stored PR Jul 13–19). See the ReferenceError rule in Conventions.
- **Two overlays trapped under the status bar** (both reorder screens' "Done" was untappable) and
  the **Wrapped modal clipped its own header** via `alignItems:center` — both rules are in
  Conventions now.
- **Notes**: auto-growing textarea, per-exercise notes attached to history and shown in History,
  per-workout notes kept OUT of the shared `workout_history` row, then synced to an owner-only
  `profiles.workout_notes` so they survive a reinstall without becoming public.
- **Recovery % stopped drifting through the day** — `pinToLastNight()`. The HRV lookback was a
  rolling 36h so it straddled two nights and shed samples as the clock advanced, and the "overnight"
  rule counted from 22:00, so evening-while-awake samples raised the score at night. It now reduces
  the pool to ONE night (HealthKit's real sleep window, else the newest contiguous block), so the
  number holds steady once you wake. Formula unchanged: 50% HRV vs baseline, 25% RHR, 25% sleep.
  Sim: `sim_recovery_pin`.
- **Polish/motion pass**: one easing token, `scaleX` progress bars, no page rubber-band, unified
  section labels, de-whitened Quick Start, sparkline fixes (inset plot, hi/lo labels, no overflow),
  History stat tiles counting up. All in Conventions. Restore point: branch
  `restore-point-pre-polish`.
- **Sub-tab memory** (`_trackerSubTab` / `_discoverSubTab`, module-level) — the swipe track only
  keeps the CURRENT tab mounted, so leaving a tab used to dump you back on its first sub-tab.
  Deliberately module-level so it does NOT touch the track's mounting (that engine has broken twice).
- **Feed foreground-refresh flicker** — a background re-fetch flipped the global loading state and
  replaced the whole array even when nothing changed. It now skips the loading toggle and bails
  when the incoming posts are identical.
- **Manual OTA update check reported "couldn't reach update server"** — the plugin REJECTS
  `getLatest()` whenever the reply carries a non-empty `message`, and the no-update reply said
  "up to date". Auto-update ignores `message`, which is why only the manual check looked broken.
  The reply is bare `{version:null}` now.
- **Settings shows which bundle is running** ("App version", tappable to check for an update).
  This is the ONLY way to tell whether an OTA landed — the app looks identical either way — so use
  it first when Mo says an update didn't arrive.

**★★ POST-TESTFLIGHT DEVICE-FEEDBACK ERA (July 20-21, 2026) — Mo testing on his phone, reporting
bugs live; each fix below is committed + pushed to main and rides the NEXT build/OTA.** A real
device build is expected "in a few hours" from the last session, so everything below ships then.
Highlights (newest first):
- **Workout finish "0m time" + duplicate-post bug (real, Mo hit it once).** The start time lived
  only in the resettable `wStart`/`elapsed` state, which the first finish nulls — a glitched-then-
  retried finish then recorded `duration = 0` and minted a NEW sid → duplicate. Fixes: a stable
  `session.startedAt` stamp drives duration (floors to real time, never 0 when sets exist); a
  `_finishedSid` tag makes a retry upsert the SAME workout_history row; and the SHARE path had the
  SAME bug in TWO more spots (the post card's `duration` read `elapsed` = the actual "0m" on the
  feed post; feed+group inserts had no idempotency). Both post tables got a `client_id` column
  (plain UNIQUE index — partial indexes can't be a PostgREST `on_conflict` target; NULLs stay
  distinct so non-workout posts are unaffected) + `on_conflict` upsert. RLS UPDATE policies already
  existed; proven with a rolled-back role-sim.
- **Apple Health feature set (all read-only, all behind the serialized `requestHealthAuth(H)` union
  auth — the boot sync fires reads concurrently and iOS honors ONE permission sheet, so a
  per-read auth call = losers rejected silently; always request the full HK_READ union).** Shipped:
  VO₂ Max 6-month sparkline card; per-workout heart rate (avg/peak, new `workout_history.hr_summary`
  jsonb, shown in History); overnight illness/overtraining signals (respiratory rate + wrist temp vs
  30-day baseline → plain-English heads-up); Resting-HR 60-day trend sparkline (down = fitter);
  auto body-weight into the body log (`readBodyWeightLog`, MANUAL entries always win, only fills
  un-logged dates / refreshes prior `source:"health"` ones, kg→user-unit, tagged "Apple Health").
  Recovery drivers rewritten from "HRV 42 vs 32" shorthand into plain-English tiles.
- **Body Battery**: sleep now moves Morning Charge on a smooth sliding scale (short nights bite
  harder); Garmin-style hourly-dot axis (green across the sleep stretch), lighter gridlines,
  2-column stat boxes; honest "Apple Health connected — waiting for data" copy via
  `isHealthConnected()` (a flag, since Apple hides read-grant state).
- **Liquid-Glass UI (partial, device-test remainder)**: translucent blurred top bar + status-bar
  OVERLAY mode (`setOverlaysWebView({overlay:true})`) so the clock/battery float over the glass;
  moved the bar up. The FULL "body content scrolls under real glass" is DEFERRED to a device pass
  (per the in-code TODO — it's the tab-swipe co-move engine + per-screen scroller clearance, exactly
  the thing that looks fine in Playwright and breaks on iOS). White-flash on chat edge-swipe-back
  FIXED (a scroll-lock effect hardcoded `body background:#fff`; now theme-bg, + dark CSS default).
- **OTA UPDATES fully wired** (@capgo/capacitor-updater, self-hosted via `/api/app-update` — see the
  OTA section below). Goes live after the NEXT Mac build includes the plugin; after that, app-code
  updates ship from any sandbox session with no Mac.
- **AppDelegate APNs fix**: the two `didRegister…RemoteNotifications` methods were missing, so the
  push token never reached JS. Added → device-verified: real DM from coach_kai buzzed the lock
  screen, tap opened the chat. **The .p8 key is PRODUCTION-ONLY** (sandbox → 403
  BadEnvironmentKeyInToken); Xcode debug builds can't receive pushes, TestFlight builds can.
- Two Fable-5 audits this era found NO correctness bugs (only low-severity hardening, applied:
  bedtime-gate date-stamp, legacy-session noon-anchor). A third audit is running as of this note.
- **Sim battery note (container recycle wiped the old gitignored build/ sims):** the committed ones
  (`git add -f`) are `sim_bootkeychain`, `sim_kcfail`, `sim_bb24`, `sim_bbgate`, `sim_health2`.
  jsdom-bootstrap.mjs is GONE — the committed sims are self-contained (inline JSDOM setup).

**★ MAC DAY HAPPENED (July 19-20, 2026) — APP IS LIVE ON TESTFLIGHT, ALL NATIVE FEATURES
DEVICE-VERIFIED.** Mo executed the whole checklist himself on Ashley's Mac (no Ashley needed).
Two builds archived + uploaded; the second carries every fix below. Verified working ON DEVICE:
login + Keychain session persistence (kill/reopen stays signed in), HealthKit permission sheet
(all types), native share sheet, offline queue, and the FULL push pipeline (DM insert → webhook
→ edge function → APNs → lock-screen banner → tap opens the right chat). First-device-run bugs
found + fixed (each verified by committed sims and/or on-device):
- **CapacitorHttp enabled** (`capacitor.config.json`) — the WebView origin can't make ANY
  cross-origin fetch ("TypeError: type error" on login and everything else). Uploads switched
  `Blob`→`File` (CapacitorHttp mangles bare Blobs). Consequences handled: offline queue can't
  sniff `e.name==="TypeError"` anymore (query() sets `err.transportFailure` / `err.httpStatus`;
  the queue keeps only transport failures), and CapacitorHttp ignores AbortSignal so query()
  races a manual timeout.
- **main.jsx never called `hydrateFromNative()`** — the exported boot hydration was never wired
  in, so every launch booted signed-out and the Preferences mirror never armed. Now awaited
  before React mounts.
- **The localStorage mirror NEVER worked anywhere** — assigning `localStorage.setItem = fn` is a
  spec-level no-op (Storage routes property-sets into stored items). Patch `Storage.prototype`
  instead (scoped to window.localStorage).
- **Session paranoia rule** (saveSession/hydrateSessionFromKeychain): never destroy a session
  copy until its replacement write is CONFIRMED; broken Keychain degrades to
  localStorage+Preferences fallback (signed-in-unencrypted beats signed-out); 4s timeouts on
  plugin calls; every step records `seshd_boot_diag`/`seshd_kc_save`, shown as a tiny `d1 ·` line
  on the auth screen (**TODO: remove before App Store submission**).
- **HealthKit auth RACE** — readRecovery/readTodayActivity/readHourlyActivity fired concurrent
  `requestAuthorization` calls; iOS honors one, the losers rejected silently → only Steps/Active
  Energy ever registered. ALL auth now goes through `requestHealthAuth(H)` (serialized, always
  the full union of types). Also: type strings MUST be from the plugin's HealthDataType union
  (invalid ones reject the whole request → no permission sheet); HK_WRITE is `["calories"]` only
  and the workout write uses `saveSample` (plugin has no writeWorkout/saveWorkout).
- **AppDelegate.swift was missing the APNs token forwarding methods**
  (`didRegisterForRemoteNotificationsWithDeviceToken` → NotificationCenter post) — the push
  token never reached JS, `profiles.push_token` stayed null. **The APNs .p8 key is
  PRODUCTION-ONLY** (sandbox send → 403 BadEnvironmentKeyInToken): debug builds can NEVER
  receive pushes — test pushes on TestFlight builds only. Both push edge functions retry the
  other APNs host on BadDeviceToken so env never needs flipping. To fire a test push: INSERT
  into `messages` from coach_kai (id 75748f50-b4a2-4cc8-bd27-53b94198875c) via MCP SQL.
- **Local Mac builds need `.env.local`** (VITE_SUPABASE_URL/ANON_KEY live in Vercel, not the
  repo) or sign-in fails; the golden rule after every `git pull` is `npm run build` THEN
  `npx cap sync ios` (sync copies the COMPILED dist). Both are in mac-day-guide.md.
Also shipped this era: **@capacitor/share** plugin via `shareLink()` helper (web
navigator.share is unreliable in WKWebView; a cancelled sheet is treated as done, not a
fallthrough); **Remember me** (email prefill + persisted opt-out `seshd_remember_optout`);
**Body Battery overhaul** — true 24h timeline (4 phases: prev-night recharge tail, yesterday
drain backward-anchored to sleepStartLevel, last-night recharge, today drain; contiguous-segment
rendering), steps-gated estimated bedtime (steps prove AWAKE only, push bedtime later, cap 4am,
only when `activityHourlyDate` is today; `activityPrevEvening` carries yesterday 8pm-midnight),
Garmin-style dot axis (hourly dots, bigger+labeled every 3h, green across the sleep stretch),
light gridlines, 2-column stat boxes incl. Resting HR + HRV (shown once Apple Health records
them), honest "Apple Health is connected — waiting for data" copy via `isHealthConnected()`
(flag = permission flow completed; Apple hides read-grant state). **Sim note: the container
recycle wiped the old gitignored build/ sim battery (jsdom-bootstrap.mjs and the sweep/flows/etc
sims are GONE — recreate as needed); the new self-contained sims ARE committed via `git add -f`:
sim_bootkeychain, sim_kcfail, sim_bb24, sim_bbgate.** A Fable-5 audit of the era's diffs found
no correctness bugs (hardening applied: gate date-stamp, noon-anchor for legacy sessions).

Earlier shipped & verified (newest first): **Polish run** (5 Playwright-verified visual fixes:
global sans fallback in index.css; profile cover scrim only over a real photo; PR modal `firstEver`
handling; zero-delta "▲ 0%" suppressed in Wrapped modal + wrapped PostCard + shared SVG;
"1 member" pluralization ×4 sites). **Story delete** — trash button in StoryViewer for your own
story (`post.userId === currentUserId`), confirmAction sheet, reuses `handleDelete` (stories are
`posts` rows); sim: `sim_storydel.mjs`. **Auth-screen logo** — big centered `<SeshdLogo size={72}/>`
above "Welcome back" (SeshdLogo now takes a `size` prop). **Wrapped story double-wordmark fix**
(see Conventions). **App Store submission assets — ALL ENTERED in App Store Connect by Mo:**
listing copy (subtitle/description/keywords/promo), screenshots uploaded, Support URL set.
Assets live in the repo: `appstore-screenshots/captioned/` (upload-ready, lifter-voice headlines)
+ `plain/` — both **1284×2778** (the 6.5" slot REJECTED 1290×2796; 1284×2778 is accepted in both
slots); `appstore-submission.md` (App Review notes + TestFlight what-to-test, paste-ready);
`public/support.html` + `terms.html` + `privacy.html` all live (a "404" was browser cache).
**App Review demo accounts (live in prod DB):** `the App Review demo account (address AND password live ONLY in App Store Connect's review notes — see the credential-hygiene entry in CLAUDE.md)` (password NOT stored in this repo — it lives in App Store Connect's review notes only; see the credential-hygiene entry in CLAUDE.md)
(follows Coach Kai so the feed + Report/Block are testable) and buddy `coachkai@getseshd.app`
(same pw, has one post) — created via SQL insert into auth.users (token columns need explicit
empty strings, profile auto-created by `handle_new_user` trigger). Login VERIFIED by Mo.
**House/demo content (live in prod DB, seeded for testers):** 4 more personas — `maya_lifts`,
`jblake_strong`, `tess_pr`, `sam_ortiz` (all `…@getseshd.app`, RANDOM unrecoverable passwords —
view-only personas, nobody signs in) + Coach Kai. Each has: **27 workout_history sessions over
~9 weeks with a real progressive-overload trend** (older rows scaled lighter via a temp SQL
`scale_w(jsonb, factor)` helper — weights stay strings rounded to 5s, so exercise Progress
charts slope upward), personal_records, feed posts (text + workout-card jsonb
`{name,duration,volume,exercises:[{name,isPR,sets:[{w,r}]}]}`), **2 group posts each** in
"Seshd Crew", a distinct bio, and an **avatar as an inline SVG data-URI in
`profiles.avatar_url`** (gradient + initials — real photo uploads are impossible from the
sandbox, and data-URIs render fine in `<img>`). Full follow mesh between them (drives
onboarding's most-followed suggestions) and they follow appreview back. Private group
"Seshd Crew" (creator coach_kai, appreview IS a member so App Review sees a live group feed;
regular testers can't join — creator-only membership — they create their own). Role-sim
verified: fresh outsider sees all profiles/posts/histories, group invisible to non-members.
**Refreshed Aug 13 (submission day):** `appreview` had 0 workouts / 0 PRs / 0 posts — the feed was
full but the reviewer's OWN app (History, charts, PRs, muscle map, profile) was blank, i.e. the half
the listing is mostly about. It now has 27 sessions cloned from coach_kai and re-dated, 9 PRs derived
from those sessions, and 2 workout posts built from its own newest sessions. The whole persona corpus
was also shifted forward — posts were 16 days stale, workouts a month — so nothing reads as
abandoned. **Two offsets were needed, not one:** posts and workouts had drifted apart, so a single
shared shift left the workouts 16 days behind. Verified after: nothing future-dated, no comment or
kudos earlier than its post. These dates go stale again — re-run the shift before any future review.
**And a real bug the reseed exposed: five exercise names in the demo corpus did not exist in the
library at all** ("Bench Press" vs "Barbell Bench Press", "Back Squat", "Leg Curl", "Incline
Dumbbell Press", "Triceps Pushdown"). `getExEntry` only tolerates bracketed suffixes — `_exNorm`
strips `(...)` but nothing else — so those sessions resolved to NO muscle and contributed nothing
to the heatmap, weekly muscle volume, muscle readiness or "most trained". Renamed in place. When
seeding demo data, resolve every name through the library first; a plausible-looking name that
isn't an exact (or bracket-suffix) match is silently invisible to every muscle feature.
Coverage now: all 13 trainable groups (Chest, Back, Shoulders, Rear Delts, Traps, Biceps, Triceps,
Forearms, Core, Quads, Hamstrings, Glutes, Calves) inside the 7-day window the heatmap actually
reads. `appreview` also follows `momo`, which is how the reviewer sees real PHOTO posts — 19 of
Mo's 74 posts carry images, so there was no need to fabricate any.
To wipe later: delete auth.users rows with `%@getseshd.app` emails (except appreview if still
needed) — profiles/posts/history cascade. Mo is added as an internal TestFlight tester. DMARC is DONE (verified live Aug 29 — see the launch-blockers entry).
(The email templates and the SMTP sender name are DONE and inbox-verified — Aug 30.) Earlier: **App Store trust & safety pass** — three things a
UGC app needs for Guideline 1.2 review: (1) **Report flow** — module-level `reportContent(target)`
+ `<ReportHost>` (mirrors `confirmAction`/`ConfirmHost`; rendered next to ConfirmHost in AppInner
so it needs `token`+`currentUserId` props), wired into profiles (the old standalone Block button
is now a `···` overflow with Report+Block), personal feed posts (PostCard's non-own `···`), group
posts (non-`isMyPost` `···`), and DM headers. Writes to the **insert-only `reports` table**
(RLS: insert only as yourself via `reporter_id = auth.uid()`, NO select policy → clients can never
read reports; **Mo triages in the Supabase dashboard `reports` table — Apple wants action within
24h**). (2) **Terms/EULA agreement at sign-up** — signup mode shows "By creating an account you
agree to Terms + Privacy, including a zero-tolerance policy for objectionable content and abusive
behavior" linking `spotr-drab.vercel.app/terms.html` (new — `public/terms.html`, matches
privacy.html style) + `/privacy.html`. (3) **Private group photos** — group photos are members-only
now, NOT in the public `images` bucket: `uploadGroupImage()` posts to the private **`group-images`**
bucket under a `{groupId}/` folder and stores the bare PATH in `group_posts.image_url`;
`signGroupImage()` mints a 1h signed URL to view; RLS helper `group_image_member_check()`
(SECURITY DEFINER) gates BOTH insert and select on group membership, so non-members 403 on signing.
`GroupDetail` signs paths lazily into `signedImgs` state (only successes cached, so transient sign
failures retry) and `resolveImg(post)` picks _localImage → signed path → legacy absolute URL.
Signed-URL shareability (a copied link works ≤1h) is the accepted tradeoff — same model Instagram
uses. Verified: RLS role-sims (member sees / outsider 403), `sim_report.mjs`, `sim_offline.mjs`.
NOTE on **offline-first**: it was ALREADY robust and is now proven — `queueWrite`/`flushWriteQueue`
(durable localStorage PATCH/DELETE queue, merges, flushed on boot AND reconnect) + the
`seshd_pending_workouts` queue for the workout POST (idempotent upsert on client `id` via
`on_conflict=id`, retried on boot+reconnect). Only offline likes/comments (POSTs) are best-effort.
Also recently: **password-reset flow** (Forgot password? on sign-in
→ Resend email → `#type=recovery` landing forces a set-new-password screen; sim: `sim_reset.mjs`);
**Resend SMTP live** on `getseshd.app` (sender `hello@getseshd.app` — the sender address MUST be
at the verified domain, a placeholder domain 550s; check Supabase auth logs via MCP `get_logs`
service `auth` when email "silently" fails, the reset UI intentionally never surfaces errors);
password minimum is **8 chars** (Supabase setting + sign-up validation — keep in sync);
**login blip fix** (loadUserData retries once silently before the "check connection" toast;
ToastHost now seeds from the queue so pre-mount toasts aren't swallowed); **iOS 18 AutoFill fix
v2** (the 4 keypad set fields are DIVs now — any focused real input attracts the pill, readOnly
included; keep them divs); **core secondary credits** (32 compounds → Abs/Obliques half-credit;
back squat/deadlift deliberately excluded — bracing ≠ half a set of abs); **AI form-guide button
removed** (all 292 built-in exercises have hand-written cues/mistakes/breathe in exerciseCues.js
— audited for duplicates/equipment-mismatch/generic filler, quality confirmed; custom exercises
get the generic fallback); **one-time custom-exercise merge migration** (`CUSTOM_MERGE_MAP_V1` +
batched `mergeExerciseNames()` — single-pair loops corrupt sessions holding two renamed
exercises, always batch; flag `seshd_custom_merge_v1`); **bug-sweep fixes** (border shorthand +
borderLeft in ONE style object breaks React's style diffing when either side is dynamic — use
per-side borders; guest auth-gate Back now returns to the app, not the marketing screen); plus
the earlier era: co-move swipe, Wrapped share-to-story, block users, native confirm sheets,
female body map, and the full security/perf audit (RLS gaps, webhook auth, race conditions).

**⚠️ THE SIM LIST BELOW IS HISTORY, NOT AN INVENTORY — most of these files NO LONGER EXIST.** A
container recycle wiped everything in the gitignored `build/`, and only the sims re-added with
`git add -f` survived. `ls build/sim_*.mjs` is the truth; `node build/run_sims.mjs` runs whatever
is actually there. The descriptions are kept because they record what each flow's tricky parts
were, so recreating one is quick — but don't go hunting for a file that isn't there, and don't
report a sim as "passing" because it's named here. The harness gotchas below the list are all
still live and worth reading before writing any new sim.

**Historic sim battery (build/*.mjs):** `sim_sweep.mjs` (full-app fuzz tour, run
plain AND with `guest` arg), `sim_flows.mjs` (finish-workout → recap + kg-unit smell scan),
`sim_reset.mjs` (password reset both halves), `sim_retry.mjs` (login blip/persistent failure),
`sim_merge.mjs` (custom-name migration), `sim_keypad.mjs` (div set fields + NumberPad),
`sim_howto.mjs` (exercise-detail guides, no AI button), `sim_report.mjs` (foreign feed post →
`···` → Report → reason → asserts POST to `reports`; needs the post author followed + Home tab —
the feed only shows followed users and boots to the tracker, not the feed), `sim_offline.mjs`
(finish workout while the save throws → lands in `seshd_pending_workouts` → fire window
offline→online → asserts idempotent `on_conflict=id` upsert + queue drains), `sim_storydel.mjs`
(seed an own `type:"story"` post → open "Your story" ring → trash button → confirm → asserts
DELETE to `posts?id=eq.<id>`; delete button is gated on `post.userId===currentUserId`), plus the older
sim_tap/str/vol/msg/
weekly/bb/hist/keychain/empty/gestures set. Sweep gotchas: nav buttons are aria-label-only
(match both), NumberPad keys fire on pointerdown not click, NumberPad portals to document.body,
and closePad arms a 500ms ghost-click swallower (wait it out before the next click).
**Stale-stub trap (bit sim_msg once):** the app loads OTHER users from `public_profiles`, not
`profiles` — any sim whose fetch stub only answers `/rest/v1/profiles` renders an empty social
UI and fails on "missing" friends. When a sim fails after a data-path change, suspect the sim's
stub before the app. Two more harness lessons (bit sim_wrappedpr): **loadUserData wipes
localStorage-seeded history/prEvents with the server copy** — seed via the fetch stub
(`workout_history` rows + `profiles.pr_events`), not just `seshd_v1`; and any share/rasterize
path dies instantly without `global.Image = window.Image` (svgToDataURL does `new Image()` —
the rejection is swallowed by the handler's catch, so nothing visibly errors). To capture a
generated share SVG, wrap the `Blob` constructor (and set `global.Blob`) — `sim_wrappedpr.mjs`
(Wrapped story SVG carries typed "Wt+Vol PR" suffixes in NEW PRs) is the worked example.

**Gesture-perf refactor (merged to main):** every touch/drag gesture in the app — `SetRow` swipe, tab-swipe, the shared `PullToRefresh` component (History/Profile/Messages), the feed's own pull-to-refresh, `StoryViewer` drag, `InsightCards` swipe, and the profile cover-photo position drag — was re-pointed from per-frame `setState` (re-rendering the whole screen on every `touchmove`) to the ref-write pattern documented above, plus a fix for vertical-scroll bleed-through during the tab swipe. A code review of this refactor caught and fixed one real regression before merge: the cover-photo drag's mouse path could freeze `coverPosDraft` at the gesture's first frame if the cursor left the small drag area before mouseup (now uses `window`-level listeners — see the Conventions note above).

**Push notifications are now fully wired end-to-end on the code/server side** — client registers for APNs, saves the token, and routes a tapped notification to the right screen (DM → chat thread, follow → profile, kudos/comment → Activity tab, streak → Tracker tab). Server-side: all 4 DB webhooks (`messages`, `kudos`, `comments`, `follows` → `send-message-push`/`send-activity-push`) and the `streak-at-risk-push` weekly pg_cron job are configured and active, confirmed sending real 200s in the edge function logs. **The only remaining blocker is Mac/Xcode-side — see the Mac day checklist below (Mo runs it himself).**

## ★★ THE UNREVOKABLE pg_net GRANT IS NOW INERT (Sep 1) — remove the EFFECT, not the permission
Mo: "what can we do about the one thing you couldn't fix? Maybe try fable 5.1?" A Fable 5.1 agent
scoped to "find a route I have missed" found a real one, and two facts that reframed the problem.
**★ THE GRANT IS SUPABASE'S DELIBERATE CURRENT DEFAULT, NOT AN OLD LEFTOVER.** Their platform
migration `20250220051611_pg_net_perms_fix.sql` runs `GRANT ALL ON FUNCTION net.http_get/http_post
TO PUBLIC` on every project with pg_net installed — which is exactly the `=X/supabase_admin` ACL
entry. So the support-ticket advice recorded earlier was based on a false premise: a ticket asks
them to deviate from their own default, and a future platform migration could re-apply it. Correct
the expectation before spending time on it.
**Every route to REMOVE the grant is blocked, and all of it was measured:** `REVOKE … GRANTED BY
supabase_admin` → `0A000 grantor must be current user`; `ALTER FUNCTION/SCHEMA … OWNER TO postgres`
→ `42501 must be owner`; `ALTER EXTENSION pg_net UPDATE` → `42501 must be owner of extension`, and
0.20.0 is newest with no update path anyway; `extrelocatable = false` so it cannot be moved; event
triggers need superuser; RLS on `net.http_request_queue` → `must be owner of table`. `postgres` is a
member of nine roles and none reach `supabase_admin`, which has zero members.
**DROP + CREATE EXTENSION *does* work** (supautils lists pg_net in `privileged_extensions` and runs
it as `supabase_admin`) **and is NOT a fix** — it re-runs the 0.20.0 script, which re-grants USAGE
and ALL on the schema/tables to PUBLIC, and it drops the queue with any in-flight webhook. Do not.
**★ SO THE FIX REMOVES THE EFFECT INSTEAD.** Every pg_net request — any role, via
`http_post`/`http_get`/`http_delete` or by writing the table directly (PUBLIC has INSERT there too)
— ends as a row in `net.http_request_queue`. `postgres` holds the TRIGGER privilege on that table
because the 0.20.0 script granted ALL to PUBLIC, so a BEFORE INSERT trigger is a single choke point
the grant cannot bypass. `supabase_functions.pgnet_enqueue_guard()` carries TWO rules covering
different attackers: the ROLE rule stops anon/authenticated outright (a direct call and a SECURITY
INVOKER wrapper both run as the caller), and the HOST rule stops pg_net being aimed off-project even
by a postgres-owned SECURITY DEFINER wrapper — which the role rule alone would permit, and which is
exactly the shape the tripwire watches, so it goes from monitored to impossible.
**Verified against the LIVE guard, not just in a rollback:** anon `http_post` blocked, authenticated
blocked, anon writing the queue directly blocked, `postgres` aiming off-host blocked, and a real
`kudos` insert still enqueued `POST …/functions/v1/send-activity-push` (queue 0 -> 1). The negative
control matters: with a deliberately wrong host allowlist the push path FAILED, which is proof the
guard genuinely sits on it — a mistyped regex here breaks notifications for every user.
**What it costs:** a future webhook to a NON-Supabase host (Stripe, Slack, Zapier) is refused until
the regex is widened. It fails LOUDLY with a message naming the function to edit.
**Reversible, but not the obvious way:** `postgres` cannot `DROP TRIGGER` or `DISABLE TRIGGER` on a
table it does not own — it owns the FUNCTION, so `CREATE OR REPLACE … RETURN NEW` disables it and
`DROP FUNCTION … CASCADE` removes it.
**NOT COVERED, and worth being honest about:** PUBLIC also has SELECT on `net._http_response`, which
stores webhook response bodies. Nothing from this role can put RLS on it. That half is still
protected only by the `net` schema not being REST-exposed — one layer, where the request path now
has two. If `net` were ever exposed, reading responses would become possible and the guard would not
help; that is what sweep step 6's first condition is for.

## ★★ SECURITY ROUND 3 (Sep 7) — the coach-link surface, proven by stripping its masks
Mo asked for a deep check. Scope: everything new since Round 2 (coach links, above all), plus
re-DRIVING the load-bearing controls rather than re-reading the notes about them. **No live hole.**
Every DB probe ran in a rolled-back transaction and was judged by ROW COUNT, never by catching an
exception; verified afterwards that nothing survived (0 test rows, follows back to 5, all profiles
back to public).
- **★ THE COACH-LINK TEST IS ONLY WORTH ANYTHING WITH BOTH MASKS OFF, AND THAT IS THE WHOLE
  LESSON REPEATING.** All three surviving accounts are `is_public = true` AND mutually following,
  so the naive version passes for the wrong reason — the first run duly reported the coach reading
  72 rows and a STRANGER reading the same 72, which says nothing about coach links at all. Redone
  with the athlete set private and every follow to them deleted inside the transaction, so the link
  was the ONLY possible grant: before redeem coach **0** / stranger **0** / stranger PRs **0**;
  after redeem coach **72 history + 61 PRs** and posts still **0**; stranger **0** throughout;
  anon reads **0** coach_links. That is the non-vacuous proof.
- **Escalation is genuinely shut, both ways.** A coach repointing `athlete_id` via direct UPDATE is
  refused by `trg_coach_link_immutable` ("only revoked_at may be changed"); forging a link for
  another athlete via INSERT is refused by RLS. Revocation is immediate — the coach path returns
  **0** the moment `revoked_at` is set.
- **★ AND ONE ALARMING NUMBER WAS MY OWN PROBE, NOT A LEAK.** "Coach reads 3 of the athlete's
  messages" looked like a scope break; the messages policy requires the READER to be a participant,
  so those 3 were the coach's own DM thread with the athlete. Re-asked as "messages where the
  athlete is a party and the coach is NOT": **0**. Count the thing you actually mean.
- **pg_net residuals unchanged and still inert**: enqueue guard trigger present AND enabled, zero
  public wrappers, `net` absent from the authenticator's config so the schema is not REST-exposed.
  `net._http_response` stays anon-SELECTable and unrevokable from here — latent only because of
  that one fact, which is why sweep step 6 exists.
- **Swept clean, so it is not re-litigated:** every `SECURITY DEFINER` function in `public` pins
  `search_path` (**0** without it — no hijack surface); RLS on all 22 tables with no `USING (true)`
  anywhere; `ai_usage`/`code_redeem_failures`/`reports` unreadable by anon; no secrets in the tree
  (the only JWT is the public anon key, `supabase/.temp` untracked, no `.env.local`, no `.p8`);
  `npm audit` 0; the single `dangerouslySetInnerHTML` renders a static hardcoded muscle-icon path
  map, not user data; PostHog still `autocapture:false` + recording off + fragments sanitised;
  `sim_mediasrc`/`sim_authhash`/`sim_undef` green.
- **Worth knowing, not a bug: the coach code is now the highest-value bearer credential the app
  issues** — a whole training history + PRs, live, versus a share code's one-time COPY of a
  program. Defended by the same 8-char/31-symbol space (~8.5e11), the redeem rate limiter that
  `redeem_coach_code` shares with the other two, instant athlete-side revocation, and the athlete
  having to mint and hand it over deliberately. Sound, but do not widen its scope casually.

## ★★ SECURITY ROUND 2 (Sep 1) — the media-URL sweep found one the first pass missed
Mo, on the tracking-pixel finding: "make sure that can happen anywhere else." So the second round
led with a full sweep for remote resources loaded from a value another user controls.
- **★ `resolveImg` IN GroupDetail RETURNED A LEGACY ABSOLUTE `image_url` VERBATIM.** The first pass
  gated seven `<img>` sites in App.jsx and MISSED this one, because it is behind a resolver rather
  than an inline expression. `group_posts.image_url` is a plain text column and its author may
  PATCH it (the author-edit trigger permits exactly that), so a group member could point their own
  post's image at `https://attacker/pixel.png` and collect the IP and user-agent of **every member
  who opens that group's feed**. Every branch of the resolver goes through `safeMediaSrc` now.
- **What the sweep RULED OUT, by looking rather than assuming:** no `backgroundImage` with a
  dynamic value anywhere (the classic thing an `<img` grep misses); no `<video>`/`<source>`/
  `<iframe>`/`<object>`/`<link>` in the whole app; all three `new Image()` sites load either a local
  base64 data URL or a `URL.createObjectURL` blob of our OWN svg, never a remote URL; the share-card
  SVG builders contain no `<image>`, no `xlink:href` and no avatar, so nothing in a rasterised card
  can fetch; and `api/profile-og.js` embeds a STATIC `og-image.png`, not the user's avatar — which
  matters because that card is unfurled by third parties.
- **★ THE GUARD IS STRUCTURAL, NOT A LIST OF SITES.** `sim_mediasrc` section 3 walks every source
  file and fails any `<img src={...}>` whose expression is not a literal, not a `safeMediaSrc(...)`
  call, not a named DEVICE-LOCAL source, not a variable this file assigns from `safeMediaSrc`, and
  not a resolver whose EVERY return goes through it. That last clause is what catches the
  GroupDetail shape: a resolver with one leaking branch fails. Red-proofed both ways — restoring
  the raw `return iu` fails it, and so does a brand-new ungated `<img>`.
- **`client_errors` / `feedback` could be attributed to anyone.** The reporter POSTed a `user_id`
  while authenticating as ANON, so the column was whatever the caller claimed and RLS had nothing
  to compare it against — anyone with the public anon key could fabricate crash reports and
  feedback against any real user, which is Mo's triage queue. The client sends the session token
  now and the policy enforces `user_id IS NULL OR user_id = auth.uid()`, plus a size CHECK the
  client's own truncation already satisfies. Verified with role-sims: a forged attribution is
  refused, an anonymous null-id report still works, an oversize payload is refused, and an honest
  report from the real user still works.
- **★ THE pg_net REVOKE DID NOT TAKE, AND THE STATEMENT SAID IT DID.** `net.http_post`/`http_get`
  carry `=X/supabase_admin` in their ACL — the grant is to **PUBLIC**, made by `supabase_admin`.
  The MCP connection is `postgres`, and Postgres SILENTLY IGNORES a REVOKE for a grant the caller
  did not make: the statement returned success and `has_function_privilege('anon', …)` was still
  true afterwards. This is the scar already recorded in Sweep #5, hit again — **check the privilege
  after the revoke, never trust the statement.** Status: NOT fixed, and not fixable from here; it
  needs `supabase_admin`. **MEASURED, so nobody re-tries it:** the MCP connection is `postgres`,
  `pg_has_role(current_user,'supabase_admin','MEMBER')` is FALSE and `rolsuper` is FALSE, so
  `SET ROLE` cannot reach the owner. The `net` SCHEMA is owned by supabase_admin too and its
  `anon=U/supabase_admin` USAGE grants were likewise made by it, so the schema-level route is shut
  as well — there is no path from any tool holding these credentials, and **the dashboard SQL
  editor connects as the same `postgres` role, so it will not work either** (an earlier note here
  suggested trying it; that was wrong). A different model does not help: this is a privilege
  limit, not a reasoning one. It is a Supabase-support request, or a platform default they may
  have since changed.
  **So it is MONITORED instead — see sweep step 6.** It stays latent rather than live because
  PostgREST exposes only `public, graphql_public` and no public wrapper forwards a
  caller-controlled URL into it; those two facts are exactly what the tripwire checks.
- **The privacy policy now names Anthropic** and says exactly what the coach sends (recent
  workouts, PRs, bodyweight trend, per-muscle volume, and — only if Apple Health is connected — the
  DERIVED recovery values), what it does not (name, email, username, photos, messages, post text),
  and that it only runs when the feature is used. The HealthKit section carries the matching
  exception. This was an App Review 5.1.1 exposure, not just tidiness: HealthKit-derived values
  reached a third party while the policy listed no AI processor.
**Deliberately NOT done this round:** `/api/ai` still accepts the client's `system` prompt verbatim
(clamped to 6000 chars) rather than selecting it server-side from a mode enum. The cost risk it
represented is now bounded by the per-user daily quota, and the change touches both coach call
sites, so it is worth doing deliberately rather than tacked onto a security round.

## ★★ THE SECURITY ROUND (Sep 1) — three Fable 5.1 audits, and no live takeover hole
Mo asked for a full security audit with a focus on account takeover. Three cold-context Fable 5.1
agents ran on disjoint scopes (auth / database / client+future-risk), all read-only, RLS verified by
rolled-back role-sims **checked by ROW COUNT, not by catching an exception**.
**The headline is that there is no live account-takeover hole.** The private-account model, block
enforcement, follow approval, group permissions and storage isolation were all driven and all held.
What follows is the set of conditions that turn ONE leaked token into permanent access, plus the
things that only bite at scale. Fixed this round:
- **★ A RECOVERY LINK PERSISTED A FULL SESSION BEFORE THE PASSWORD WAS SET.** `saveSession` ran
  unconditionally in the `type=recovery` branch, and a recovery link opens in SAFARI (the AASA file
  claims only `/u/*` and `/p/*`). Combined with sessions that never expire (below), starting a reset
  on a borrowed computer and walking away left a permanent signed-in session for the next person.
  The session is held in MEMORY now and persisted only after `updatePassword` returns. A reload
  mid-recovery drops it and needs a fresh link — correct, since the link is single-use anyway.
  Sim: `pw_recoverysession`, red-proofed (the pre-fix build stores the recovery token immediately).
- **★ EVERY USERNAME LOGIN SHARED ONE THROTTLE BUCKET.** `username-auth` calls
  `/auth/v1/token` from the edge runtime without forwarding the caller's IP, and GoTrue keys its
  sign-in limit on client IP — so one person guessing passwords could 429 username login for
  EVERYONE, and guessing had no per-caller cost. It forwards **`cf-connecting-ip`**, never the
  caller's own `x-forwarded-for`: Cloudflare SETS the former and refuses a spoofed one at the edge,
  while the latter is caller-controlled and would let an attacker mint a fresh bucket per request —
  worse than no limit, because it looks like one. Deployed v3 and verified against the REAL endpoint
  (a real username + wrong password still returns `400 invalid_credentials`, not a 500).
- **★ `/api/ai` WAS AN UNMETERED CLAUDE PROXY FOR ANY ACCOUNT HOLDER.** "Any valid token" was the
  only gate; one account could call it without limit at 2000 output tokens a time. `ai_quota_consume`
  (SECURITY DEFINER, `authenticated`-only, keyed on `auth.uid()`) counts per UTC day, called with
  the CALLER'S OWN token so no service-role key is needed in Vercel and nobody can inflate someone
  else's count or reset their own. Measured in a rolled-back probe: limit 40 → 40 allowed, 5
  refused, anon refused. **Fails OPEN on a transport error deliberately** — the coach breaking
  because the counter blinked is worse than a few un-metered calls.
- **★ A SERVER-SUPPLIED MEDIA URL IS ANOTHER USER'S INPUT.** `avatar_url`/`cover_url`/`image_url`
  are plain text columns rendered as `<img src>` to everyone who sees that person; a direct PATCH
  could point one at `https://attacker/pixel.png` and collect the IP + user-agent of every viewer
  who scrolls past. `safeMediaSrc()` is the one gate (Supabase storage over https, `data:image/*`,
  `blob:` — everything else falls back to the initial). Applied at all seven server-supplied sites.
  Sim: `sim_mediasrc` (19 checks incl. suffix-attack hostnames and `data:image/svg+xml`).
**Known and NOT fixed here — Mo-side, dashboard only:** sessions carry `not_after = NULL` (verified:
9 live, one 58 days idle and still valid) — that needs Supabase's session timeout, a paid feature;
and captcha on signup/token/recover, which is the real fix for the shared **30/hour project-wide
email budget** (anyone with a username list can starve every reset AND every signup, since
confirmation is on) — but see the captcha entry below before treating that as a dashboard task.
**★ "Secure password change" IS ON (Mo, Sep 5 2026), AND IT LIVES INSIDE THE EMAIL PROVIDER PANEL**
— Authentication → Sign In / Providers → click **Email**, not the Settings page, which is where an
earlier version of this file sent Mo and where he could not find it. Safe here because Seshd has NO
in-app change-password screen: `sb.updatePassword` has exactly ONE caller, `NewPasswordScreen`, on
the emailed-recovery path, whose session is seconds old and therefore inside the 24h "recently
logged in" window. **Its sibling toggle "Require current password when updating" is deliberately
OFF**: nothing in this app ever collects a current password, so it can protect nothing the first
one does not, and the docs do not say whether it exempts the RECOVERY flow — where by definition
there IS no current password to supply. Zero upside against an unverified way to permanently break
the one email that must work.
**★ AND CAPTCHA IS A BUILD, NOT A TOGGLE — ENABLING IT TODAY LOCKS EVERY USER OUT.** GoTrue starts
REJECTING any `/auth/v1/signup`, `/auth/v1/token` or `/auth/v1/recover` that carries no
`captcha_token`, and this app sends none anywhere (`grep -ri captcha src/ supabase/functions/ api/`
→ zero hits). Five call sites would need one, and the awkward two are in `username-auth`, which
calls `/token` and `/recover` from the EDGE — a browser widget cannot mint a token there, so the
client would have to forward one through the function. It needs an hCaptcha/Turnstile account plus
a widget on AuthScreen; budget it as real work. This was described as "two toggles, ~3 minutes" in
a chat message and that was wrong.
**Known and NOT fixed here — code, next round:** `client_errors` accepts anonymous inserts with a
spoofable `user_id` and no size cap; `pg_net`'s functions are EXECUTE-able by `anon`/`authenticated`
(a latent SSRF that is inert only because `net` is not REST-exposed — revoke it while it is free);
`/api/ai` still takes the client's `system` prompt verbatim (clamped to 6000 chars) rather than
selecting it server-side from a mode enum; and the privacy policy does not name Anthropic as a
recipient, which matters because HealthKit-derived recovery values are in the coach payload.
**★ THE RANKED FUTURE RISK, worth re-reading before adding anything:**
1. **The OTA channel is the highest-value target and has the fewest controls** — a push to `main` is
   code on every phone in minutes with no signature check and no App Review. Everything else is
   bounded by one bad account; this is bounded only by GitHub/Vercel account security. Bundle
   signing needs a Mac day; 2FA + branch protection do not. **DONE Sep 5 2026: GitHub 2FA, secret
   scanning, and a `main` ruleset (Restrict deletions + Block force pushes) with enforcement
   Active.** "Require a pull request before merging" was deliberately UNTICKED — on a one-person
   repo it stops nothing (an attacker holding the account opens and merges their own PR) while
   sitting directly on the path every OTA bundle takes to every phone. **Two traps worth keeping:**
   a RULESET does not appear in the REST branch list's legacy `protected` field, which still reads
   `false` — that field only reports classic branch protection, so it cannot confirm or deny a
   ruleset; and a ruleset created but left on enforcement status **"Evaluate"** logs and blocks
   NOTHING while looking configured on screen. Bundle SIGNING is still the open half.
2. `CLAUDE.md` is public and is the best attack guide this app will ever have (see the entry below).
3. **"Any valid token" is the only gate on server-side spend** and the next endpoint will inherit
   the shape. One shared `withUser(req)` helper that verifies AND meters would make it structural.
4. **Rendering a server-supplied URL** was done at seven independent sites with no shared validator
   — the N-copies class in URL form. `safeMediaSrc` exists now; use it for video/second-photo too.
5. `appUrlOpen` never checks the host — harmless while the only scheme is the AASA-bound universal
   link, and a hole the moment a custom `seshd://` scheme is added (Sign in with Apple, a widget).
6. **PostHog is one env var from being on and its defaults are unsafe here** — `autocapture` sends
   the text of every tapped element (DM bubbles, captions, notes). Set `autocapture:false` in the
   init object now so flipping the key later cannot regress privacy.

## ★★★ THE REPO IS PUBLIC, AND IT HELD A LIVE PASSWORD (Sep 1) — credential hygiene rules
A three-way Fable 5.1 security audit found this and it is the most serious thing in the sweep.
`moproblems49/spotr` is **`"visibility": "public"`** (checked via the GitHub API, not assumed), and
`CLAUDE.md`, `appstore-submission.md`, `mac-day-guide.md` and `submission-day-guide.md` all carried
the App Review demo login — email AND password — in plain text. The account is live: it has signed
in, owns a group, has 2 public posts, and had **7 sessions open, none of which expire**. Anyone on
the internet could read the password, sign in, post to the public feed, DM every user, change the
password to lock Mo out before the next review, and spend the Anthropic key through `/api/ai`
(which gates on "any valid token" and has no quota).
**Scrubbed from the working tree the moment it was confirmed — but a scrub is NOT the fix.** Git
history still contains it, and a public repo's history is trivially readable. **The fix is
ROTATION**, which is Mo-side (Supabase dashboard). **DONE Sep 5 2026** — the exposed password is
dead, and the live credential now exists only in App Store Connect's review-notes field, per the
standing rule below.
**Standing rules from here:**
- **`CLAUDE.md` IS A PUBLIC DOCUMENT.** It is also the best attack guide this app will ever have —
  it names every guard's blind spot, every deliberate SECURITY DEFINER, and the exact rate-limit
  numbers. Nothing in it may be *actionable without an account*: no passwords, no tokens, no
  service keys. Project refs and the anon key are fine (both are public by design).
- **The same applies to `build/*.mjs` fixtures**, which carry real user UUIDs, and to the guides.
- **A credential must live in exactly one place, and it is never the repo.** The review login
  belongs in App Store Connect's review-notes field only.
- `supabase/.temp/` is now gitignored and untracked (CLI scratch state — project ref and pooler
  HOST, no credential in it, verified before untracking).
**If the repo is made private later, this rule stays**: history is already public, and a private
repo still gets cloned onto laptops.

## ★★ THE PERSISTENCE CLUSTER (Sep 1) — the reorder, and two EXEMPTIONS that were simply untrue
Mo: "finish the remaining list." Three more "looked saved but wasn't" bugs, then a Fable 5
cold-context audit that found four defects — two of them in the fix, one of which could ERASE the
thing it was meant to save. Nothing reached a phone until the audit had reported.
- **★ REORDERING THE PROGRAM LIST was a bare `setStore`**, and the query behind it is
  `order=created_at.desc`, so the drag was undone by the next foreground every time. The order now
  lives on `profiles.program_order` (jsonb array of ids). **An array on the profile rather than a
  `sort_order` column on `programs`, deliberately**: a drag moves every row between the two
  indices, so a per-row column means N writes for one gesture, while this is ONE atomic PATCH that
  the durable queue already retries. `orderProgramsBy` is the one definition and is tolerant in
  BOTH directions — an unmentioned id keeps its query position AFTER the ordered ones (a program
  created on another device still appears), a stale id finds no row, a duplicate is consumed once,
  and ids compare as strings. This is a display preference and **must never be able to hide a
  program**. Not added to `public_profiles` (which lists its columns explicitly).
- **★ `custom_exercises` AND `body_log` WERE EXEMPT IN `sim_settingsrace` ON REASONS THAT WERE NOT
  TRUE, AND AN EXEMPTION IS ONLY AS GOOD AS ITS JUSTIFICATION.** "list edits are additive" stopped
  being true the day Settings grew Remove and Clear-all; "append-only log" was never true (an entry
  REPLACES the existing one for its date). The custom-exercise one is the worse: `loadUserData`
  UNIONS local with server, so a refresh landing before the PATCH **resurrects the exercise you
  just deleted**, and the next persist writes it back — the removal permanently fails, which is
  worse than a toggle flipping back. Both are in the recent branch now and both exemptions are
  DELETED, so the guard enforces the fix instead of excusing it. **When a guard is green because of
  an exemption, re-read the exemption's reason before trusting the green.**
- **`markSettingsEdit()` exists because a lazy module cannot assign the module-level `let`** — an
  ESM import binding is read-only from the importing side, the same trap the `_discoverSubTab`
  getter/setter pair exists for.
**★★ THE FABLE AUDIT THEN FOUND FOUR, AND TWO WERE MINE:**
- **★ `nextOrder` WAS CAPTURED BY A SIDE EFFECT INSIDE A `setStore` UPDATER, AND REACT DOES NOT
  ALWAYS RUN THAT UPDATER EAGERLY.** It only does so when the hook's fiber has no pending update —
  and this store's fiber takes interval-driven ones (the message poll, the feed refresh, the health
  sync). Measured against the repo's own React 19.2.5: with any prior update pending, the captured
  value was `[]`, so the PATCH would send `program_order: []` and **erase the saved order**,
  silently, because the local render is still correct and the loss only shows on a later
  foreground. The handler already held `arr`/`oldIndex`/`newIndex`, so the fix was to compute the
  new order OUTSIDE the updater. **The identical shape at the custom-exercise Remove is
  PRE-EXISTING and worse — an empty capture there PATCHes `custom_exercises: []`, wiping every
  custom exercise and stripping the muscle mapping from every past workout that used one** — fixed
  in the same pass by deriving from `store.customExercises`.
- **★ THE 20s GUARD PROTECTED A KEY NOTHING READS.** `programOrder` was in the recent branch and
  correctly ordered, but `programs` is what the list RENDERS, it is assigned unconditionally, and
  it was ordered from `me.program_order` alone — so a refresh inside the window re-served the stale
  order and the list visibly reverted under the user. **The `bodyType` scar one level removed: the
  field was mentioned in the guard and the mention did not govern what was drawn.** Ordering now
  comes from the EFFECTIVE order (`recentEdit ? prev.programOrder : serverProgramOrder`).
- **The automatic Apple Health weight import was stamping `markSettingsEdit()`**, and the stamp is
  GLOBAL — for 20s it makes `loadUserData` trust the local copy of theme, unit, notificationPrefs,
  customExercises, bodyLog and programOrder. So on any morning-with-a-new-weigh-in boot, a settings
  change made on another device was ignored by exactly the load that should deliver it. Unstamped:
  the import is idempotent and already durable, so it needs no window. **A stamp that means "the
  user just changed a setting" must not be set by something the user did not do.**
- **`sim_settingsrace` read `src/App.jsx` ONLY**, so the lazy screens' `profiles` writes were
  outside its reach — deleting BodyTrackingScreen's stamp left the entire battery green. It sweeps
  `jsxFiles()` now. Its stamp counter was also off by one in the vacuous-pass direction (the
  helper's definition line matches both regexes).
**Sim: `pw_reorderpersist`** (16 checks) + `sim_settingsrace` section 5. Red-proofed individually.
**★ AND THREE OF ITS OWN CHECKS WERE VACUOUS BEFORE THEY WERE REAL, EACH A DOCUMENTED TRAP:**
the first red-proof reverted `src/App.jsx` alone, which then **did not COMPILE** (BodyTrackingScreen
imports `markSettingsEdit`), so the confident failures were a stale bundle rather than a red proof —
**a red-proof build that fails is not a red proof; check the build succeeded**; the custom-exercise
check passed on BOTH builds until it waited out the **30s foreground-refresh throttle**, since
`visibilitychange` inside that window is a no-op (the `pw_switch` trap again, and note the 30s
throttle and the 20s edit window must be lined up deliberately: wait the throttle out BEFORE the
edit); and the revert check passed on the broken code because the fixture **omitted**
`program_order` from the stubbed profile, so the effective-order lookup fell back to the local copy
and hid the bug — *a fixture that is accidentally right because of what it omits is a future
misdiagnosis*. Each now carries a `[control]` assertion that the refresh actually ran.
**★ AND THE BATTERY CAUGHT WHAT A STANDALONE RUN COULD NOT: `jsxFiles()` RETURNS REPO-RELATIVE
PATHS.** `sim_settingsrace` passed from the repo root and failed inside `run_sims` with
`ENOENT src/lazy/AICoachModal.jsx`, because the runner uses its own cwd. Join onto `ROOT`; **a
guard that only works from one working directory is a guard that will silently stop running.**

## ★★ THE HEALTH ENGINE REOPENED FOR THREE GAPS (Sep 1) — and two of the five "findings" were false
Mo asked for this cluster. The engine has been CLOSED since Aug 8 for good reason (rounds 5-6 of
that era were fixing regressions from rounds 4-5), so every finding was MEASURED before it was
believed and every fix red-proofed on its own. **Two did not survive that.**
- **★ SPLIT ACTIVITY FRESHNESS SPLIT THE HEADLINE FROM THE CURVE BY 14 POINTS.** `store.activity`
  (daily totals) and `store.activityHourly` (hour buckets) come from SEPARATE HealthKit reads with
  SEPARATE date stamps, and `readHourlyActivity` returns null on its own if every dataType spelling
  fails — so "totals are today's, buckets are yesterday's" is reachable. In that state
  `activityRawSinceWake` returns null, the HEADLINE falls back to whole-day totals, and the CURVE
  charged **nothing at all**. Measured on a 13k-step day read at 18:00: headline 69, curve 83,
  which the endpoint pin then draws across a few pixels — the exact symptom rounds 4-7 kept
  closing, via a path nobody had tested. Fixed with ONE shared `wholeDayActivityRaw` plus a curve
  branch that spreads the headline's own figure across today's elapsed waking hours. Gap 14 -> 1,
  and the both-fresh case is byte-identical. **The safety property is what made this reopenable:
  the new branch runs ONLY where the curve previously did nothing, so every fresh-bucket fixture
  in the battery is untouched by construction.** This is NOT the smear the headline's rest walk was
  fixed for — there, spreading changed the rest-recharge credit and so the total; here rest
  recharge is already gated off by the same staleness, so it only redistributes drain the headline
  has already decided on.
- **★ A MISSING RESTING-HR READING RAISED THE SCORE — the HRV ceiling's sibling never got it.**
  The "unknown signal is ceilinged at what a typical one would have produced" guard was written for
  HRV only. Measured: everything exactly at baseline, a COMPLETE read scored **0.80** and the same
  day with RHR missing scored **0.82**. The bad direction is worse than the tidy one — a genuinely
  elevated resting pulse (66 against a 55 baseline, the classic coming-down-with-something signal)
  scores **0.62**, and the same day with that one reading missing scored **0.82**: a failed sensor
  read turned a back-off day into a better-than-normal one. Both ceilings are now accumulated into
  ONE bound so a read missing BOTH heart signals is held to what both-typical would have scored,
  rather than to the looser of two independent bounds; the HRV-only case is arithmetically
  unchanged. The floor is untouched — 0.62 is still 0.62. Textbook "one guard that didn't get
  copied", this time in the health maths.
- **★ `store.recovery` NEVER EXPIRED, AND `capturedAt` — WRITTEN FOR EXACTLY THIS — HAD ZERO
  READERS.** It is only ever overwritten by a SUCCESSFUL read (`recovery: rec || p.recovery`), so a
  watch that dies, sits on the charger or loses its permission leaves last week's HRV, pulse and
  sleep driving charge0, the muscle map's colour and the headline, with nothing on screen saying
  the data is old. The engine already had an honest answer for "no signal at all" (charge0
  estimated from training recency) and it could never be reached. `freshRecovery(store, now)` gates
  at **36h**, matching `readRecoveryFrom`'s own read window — a snapshot older than the window it
  was drawn from cannot correspond to any night a fresh read would find. **A snapshot with NO
  `capturedAt` is treated as FRESH on purpose**: that is exactly today's behaviour, so shipping the
  guard cannot blank the number for anyone holding a pre-`capturedAt` snapshot, and it tightens as
  new snapshots land rather than changing what anyone sees the day it ships. (`sim_bbmatch`'s
  fixture has no `capturedAt`, which is what proves the backward-compatible path is live.)
- **FALSE FINDING 1: `muscleReadiness` is NOT missing a unit conversion.** The one place it compares
  a weight (`topW` against the lbs-held `store.prs`) converts correctly via `topLbs`; everything
  else it accumulates is a SET COUNT, which is unitless. Nothing to fix.
- **FALSE FINDING 2: `weekKeyFor` has NO DST collision.** Swept three years of days across nine
  zones including four with MIDNIGHT DST transitions (Santiago, Havana, Asuncion, Beirut): zero
  malformed weeks, zero misfiled days. Local date-component arithmetic normalises correctly and
  `dateKeyOf` reads local parts, so the pair is sound. The predicted March-2029 collision does not
  exist.
**Sim: `sim_bbstale`** (22 checks). Red-proofed at **6 failures** with every control green — the
gap measured 14 on the old code, exactly matching the independent probe. It compares the
SECOND-to-last curve point on purpose: the last is pinned to the headline by construction, so
measuring through it can only ever report agreement.
**★★ AND THE COLD-CONTEXT AUDIT — RUN BEFORE PUBLISHING, WHICH IS THE WHOLE POINT OF THAT RULE —
FOUND FOUR MORE, THREE OF THEM IN THE FIX ITSELF.** The bundle was held; none of these reached a
phone. All four are now fixed and pinned by `sim_bbstale` section 4, which could see NONE of them
before (it used `history: {}`, only `activityHourlyDate = YEST`, and only a today-07:00 wake).
- **`damp` was not the headline's damp.** The curve damps activity by 0.6 when `sessions.length`,
  but `sessions` spans up to three date keys filtered only by `endMs <= now`, while the headline's
  `workoutDrain` counts ONLY sessions since wake. So a workout YESTERDAY EVENING — or one before
  this morning's wake, or one outside the 24h window that is never drawn — made the curve damp
  when the headline did not: measured 6 points high, all day, flattering. **The block FOUR LINES
  ABOVE already had `sessions.filter(x => x.endMs >= wakeMs)` with a comment describing this exact
  bug for the workout scale; `damp` never got it.** One-guard-didn't-get-copied, inside a single
  function. Inherited on the fresh path, but the commit hoisted `damp` specifically to share it
  and asserted it matched the headline — it did not.
- **The new branch was gated on the DATE STAMP, the headline on the DATA.** `activityHourlyDate ===
  today` is a PROXY for "the buckets are usable"; the headline's real test is
  `activityRawSinceWake(...) != null`, which is also null when the buckets exist but are EMPTY —
  and `readHourlyActivity` genuinely returns 24 all-zero buckets stamped TODAY when `gotAny` was
  set by `prevEvening` alone. In that state the split was still 15 points. One `hourlyUsable`
  predicate now serves both the per-hour branch and the fallback. **Proxies break — this is the
  `isDark` lesson in a third costume.**
- **The hour that STRADDLES MIDNIGHT was dropped whole.** The branch was gated on the hour's START
  being today, which discarded its today-half too. Measured on a night-shift shape (trusted wake
  yesterday 23:40, read 01:30): that segment fell **1** point instead of **7**, i.e. only awake
  drain. Clamping `from` to today's midnight — exactly the window `elapsedH` measures — makes the
  spread sum to the headline BY CONSTRUCTION rather than by hope.
- **`muscleReadiness` never got the freshness gate**, so gating charge0 made ONE SHEET contradict
  itself: the headline correctly fell back to the training-recency estimate while the driver tiles
  beside it still printed a week-old HRV under the words "Today's pulse", and the muscle map stayed
  coloured by the stale score. **A partial fix here is worse than no fix** — before, the screen was
  wrong but consistent. `freshRecovery` MOVED TO `core.js` for this: `strength.js` must never import
  `health.js` (the extractor asserts that layering) and core is the leaf both already import.
**Probe lessons from chasing these, all mine:** comparing headline to the SECOND-to-last curve
point is right at midday and meaningless pre-dawn, where the last two points can be 50 minutes
apart and the tail spans a phase boundary — three separate "gaps" I measured that way were the
curve's own slope, not a disagreement. What settled it was isolating ONE segment and diffing it
against a bundle with only that fix reverted. **When a measurement disagrees with the arithmetic,
suspect the measurement first.**
**The lesson that repeats: 2 of 5 findings were wrong, and only measuring told them apart.** Same
hit rate as the design-critique era, where two of the three findings worth acting on turned out to
be false. An audit finding is a claim, not a result.

## ★★★ THE SILENT-FAILURE CLUSTER (Sep 1) — four writes that reported success they never earned
Mo picked this off the audit list: "a 'saved!' message for something that didn't save is exactly
how someone loses a program." Four sites shared ONE shape — an optimistic `setStore`, a server
write whose failure was discarded (an empty `catch`, or a bare `fetch` whose `res.ok` was never
read), and no way for the user to find out. That is the dominant bug class in this app wearing a
new hat: `loadUserData` REPLACES 28 store keys wholesale on every boot and foreground, so a
local-only change looks perfectly saved, survives a tab switch, and is gone on the next launch.
- **★ THE GUEST MIGRATION TOLD PEOPLE THEIR WORKOUTS WERE SAVED WHILE DELETING THEM.** Every
  per-row upload in `migrateGuestData` caught its own error into `devError` and carried on, so a
  run where the `workout_history` POSTs were refused still cleared `seshd_guest` and toasted
  **"Your progress is saved to your account."** The data was not merely un-uploaded: the next
  foreground replaced `history` with the server's shorter list, so the refused sessions were gone
  from the PHONE too. Now: a `failedRows` count, ONE retry pass (the upsert is idempotent on `id`,
  so re-sending a row that landed is a no-op and the dominant failure here is transient), and a
  toast that names the shortfall. **Keeping `seshd_guest` set to force a retry was considered and
  is WRONG** — `isGuest` initialises from that flag, so the next launch would boot as a guest
  despite holding a real session. The retry belongs in the durable write queue, not in the flag.
- **★ `queueWrite` REFUSED EVERY POST, SO SEVEN CALL SITES THAT LOOKED DURABLE WERE ONE-SHOT.**
  The exclusion is right in general (replaying a POST can double-insert) and wrong for a POST whose
  URL names an `on_conflict` target — that is an UPSERT, exactly as safe to replay as a PATCH.
  Callers opt in with `idempotent: true` rather than the queue sniffing the URL, so the guarantee
  is asserted by whoever knows it holds.
  **CORRECTION, and the commit message overclaimed it: only ONE call site opted in** (the guest
  migration's history retry). The six `personal_records?on_conflict=user_id,exercise_name` POSTs
  still degrade to a one-shot `query()` offline, exactly as before — the mechanism is fixed, the
  call sites are not. Do not convert them without reading the next bullet first.
- **★★ AND WIDENING THAT MECHANISM SHIPPED A WORSE BUG THAN THE ONE IT FIXED — FOUND BY THE
  COLD-CONTEXT AUDIT, AFTER IT WAS ALREADY LIVE.** The queue dedupes on `path + method`, which
  identifies a ROW only for PATCH/DELETE/PUT: those carry a row selector in the URL
  (`programs?id=eq.X`), so two rows are two paths. **A queued POST's path is the TABLE plus its
  conflict target and is IDENTICAL for every row — the row id lives in the BODY** — so the moment
  POSTs were allowed in, each one evicted its predecessor. Measured through the real UI: a guest
  with 6 workouts signing up OFFLINE queued **1 of 6**; at 55 workouts, 54 are lost. And because
  `queueWrite` resolves gracefully, `failedRows` stayed 0, so the honest toast never fired and the
  user was told "Your progress is saved to your account" — **the exact bug the opt-in was added to
  fix, reproduced by the mechanism that fixed it.** POSTs are never deduped now.
  **Why the guard could not see it: `pw_silentfail` §5 refuses with a 403, which the durable queue
  correctly DECLINES, so the whole offline path — the one where the queue actually takes ownership
  — was untested.** A refusal and a dropped connection are different code paths in this app and a
  guard that only drives one is blind to the other by construction. §7 drives the offline path now
  and goes red at "queued 1 of 6".
- **★ AND THE "ONLY THE CREATOR CAN CHANGE WHO'S IN IT" MESSAGE WAS WRONG EVERY TIME IT COULD
  APPEAR.** It was selected by ROLE (`createdBy !== currentUserId`) rather than by what the server
  answered. Two facts kill that: `enforce_group_creator_manages` explicitly PERMITS a non-creator's
  leave (its own exception text is "members may only leave"), and a non-creator cannot reach the
  invite UI at all — `GroupDetail` gates the whole block on `currentUserId === g.createdBy`. So the
  only membership write a non-creator can produce is a leave, which the server allows, meaning the
  role branch fired **only when the real cause was a dead connection** — telling a member they were
  not allowed to leave a group they are always allowed to leave. It branches on `status === 403`
  now. **The general rule: report the cause the SERVER gave, never the cause you inferred from who
  the caller is** — and read the actual trigger definition rather than this file's summary of it,
  which is how the wrong inference got made.
- **The `_silent` program save fired one PATCH and gave up**, so a rest tweak, a day reorder or an
  exercise added from the day-preview sheet was lost outright when offline or on a dead token —
  while `handleProgramEdited`, ten lines below it, already had the durable pattern. Same rule as
  the duplicated-formula class: when two paths do the same job, the copy is where the bug lives.
- **`createGroup` left a refused group in the list holding a LOCAL `uid()` id**, and that is worse
  than one broken group: the unread-dot query splices those ids into an `in.()` on a uuid column,
  so a single failed create 22P02'd the WHOLE query and killed the dot for every group. Rolls back
  now — and `isServerId` stays, because it covers the in-flight window the rollback cannot.
- **`updateGroupMembers` is refused by a real DB guard and could not tell.**
  `enforce_group_creator_manages` only lets the CREATOR rewrite `member_ids`, and a bare `fetch`
  RESOLVES on 4xx straight past an empty catch — so a non-creator adding someone saw them appear
  and vanish on the next foreground. Reverts and names the reason.
**Sim: `pw_silentfail`** (5 sections, 20 checks). Red-proofed at **7 failures** on the group/program
half and **3** on the migration half, with the `[control]` section and every reachability check
staying green — which is what distinguishes a real failure from a broken fixture.
**★ AND ITS FIRST DRAFT PASSED VACUOUSLY IN TWO DIFFERENT WAYS, BOTH ALREADY IN THIS FILE.**
Sections 3 and 4 seeded the group and the program into `localStorage` only, so `loadUserData`
replaced both wholesale and the checks reported "the group is not on screen" and an empty write
queue — blaming the app for a FIXTURE gap (seed through the STUB). Then the leave-confirm selector
was `/^(Leave|Leave Group|Confirm)$/`, which matched the page's own "Leave Group" button underneath
the sheet, so the confirm never fired, nothing happened, and **"a refused leave does NOT drop the
member" passed because the flow never ran.** Both fixed, and section 3 now asserts a server write
was ATTEMPTED before believing anything about the rollback. A check satisfied by the flow never
running is worth nothing.

## ★★ THE OTA BUNDLE WAS 74% ART THE PHONE NEVER OPENS (Sep 1)
Measured, not guessed: of a 1,898 kB bundle, **1,414 kB was image files nothing in the app loads.**
`npm run build` copies `public/` into `dist/`, and the zip is made from `dist/`, so every PWA
manifest icon, the apple-touch-icon, the 752 kB App Store 1024 and the 192 kB OG image rode along
to every phone on every update. The native shell loads exactly ONE image from `public/`:
`icon-192.png`, which `SeshdLogo` renders and the notification payload names. Everything else there
is browser and crawler furniture.
The publish recipe now excludes them (`-x` list in `api/app-update.js`, with `bundles/*` folded in
so the nested-zip trap is structural rather than a remembered step). **1,898 kB -> 485 kB.** The web
deploy is untouched and still serves all of it.
**★ THE RISK OF AN EXCLUDE LIST IS EXCLUDING SOMETHING THE APP NEEDS, WHICH 404s ON DEVICE WHERE
NOTHING HERE WOULD SEE IT — so `build/ota_assets_check.mjs` asserts BOTH halves**: every asset the
BUILT output references is present, the web-only art is absent, and there is no nested zip.
Red-proofed both ways (the fat bundle fails the exclusion half; a bundle with `icon-192.png` deleted
fails the safety half). It reads the BUILT output rather than the source because **rolldown emits
string literals in BACKTICKS** — a grep for `"/icon-192.png"` with double quotes finds nothing and
reports a clean bill for a bundle that is missing the file. That exact mistake was made twice in
one session, once on this and once when checking whether a fix had reached a shipped bundle.
**★ AND THE GUARD IMMEDIATELY CAUGHT A MISTAKE I MADE WHILE WRITING IT.** `og-image.png` and
`favicon.svg` were both referenced by NOTHING, so I wired both into `index.html` — OG tags for link
previews (real value now the app is public) and a `<link rel="icon">`. The boot test then showed
**`404 /favicon.svg` on every launch**, because the link makes the app request a file the `-x` list
excludes. A native WebView has no tab to draw a favicon in, so the link bought nothing and cost a
request per launch. OG tags kept, favicon link reverted. **Wiring up an unreferenced asset and
excluding it from the bundle are opposite decisions — make one or the other, not both.**

## ★ A MISSING PROFILE ROW WAS RESETTING FOUR SETTINGS TO THEIR DEFAULTS (Aug 31)
Found as an aside by the theme audit, fixed on Mo's say-so. `loadUserData` rebuilt the settings
block with `me?.x || <constant>`, so whenever the user's own `profiles` row came back ABSENT — an
empty response, a failed fetch, an RLS refusal — the constant won and the user's choice was thrown
away. Not one field: **four**. `theme` is the visible one (the whole app flips back to light),
`unit` is the dangerous one (every number on screen changes meaning without the user touching
anything), `defaultRestTime` silently returns to 120s, and `notificationPrefs` re-enabled four
toggles the user had turned OFF.
**This is NOT the `_lastSettingsEditAt` race** that `pw_switch` `[race]` already covers — that
guards a 20-second window right after an edit, while this fires whenever the row is missing,
however old the edit. Same "one guard that didn't get copied" shape as the sign-out audit:
`strengthSex` and `bodyType`, two blocks further down the SAME object literal, already carried the
`prev.`-fallback and these four never got it. The `prev.currentUserId === currentUserId` check in
the fix is load-bearing rather than decoration — it is what stops one account's settings leaking
into the next one on a shared phone.
`notificationPrefs` layers defaults -> local -> server so the server still wins per key when it
HAS one; the other three are `me?.x || (sameUser ? prev.x : null) || <constant>`.
Sim: **`pw_settingsreset`**, which answers the profiles GET with `[]` and asserts all four survive,
plus a fifth check that the app is still PAINTED in the chosen theme — a store value that never
reaches the paint would be a pass on paper and a light-themed app on screen. It carries a CONTROL
case (row present, settings agree) so a broken fixture shows up as a red control rather than as a
false pass. Red-proofed: control green, all five red on the old code, naming the exact values
(theme=light, unit=lbs, rest=120, messages=true, painted rgb(246,245,243) vs midnight's rgb(10,12,18)).
**`build/` IS GITIGNORED** — the 129 files in it are tracked only because they were `git add -f`'d.
A new sim that is merely `git add`ed is invisible to git and vanishes on the next container
recycle, which is exactly how the original battery was lost. Force-add every new one.

## ★ The demo personas are GONE, and the group hand-over trigger got its first real workout (Aug 31)
Mo's call once review cleared. Deleted: `maya@`, `jordan@`, `tess@`, `sam@`, `coachkai@` — five
content personas, via `delete from auth.users where email like '%@getseshd.app' and email <>
'the App Review demo account (address AND password live ONLY in App Store Connect's review notes — see the credential-hygiene entry in CLAUDE.md)'`. **`seshdreview` (appreview@) was deliberately KEPT and was never in the
question Mo answered**: any future native change needs a new review, and that needs a demo login
with a populated app. It still has 2 posts / 29 workouts / 21 PRs, so its own History, charts and
muscle map still demo correctly.
**Blast radius, measured BEFORE deleting rather than after** (this is the step worth copying):
34 posts, 135 workout_history rows, 21 PRs, 10 group posts, 36 follows, 7 DMs, 10 kudos,
2 comments, 1 group. Crucially **zero persona kudos or comments sat on Mo's posts**, so his own
content lost nothing — his 21 kudos and 80 posts are untouched. Zero storage objects, because the
persona avatars were always inline SVG data-URIs. Backup: `persona_wipe_backup_20260831`
(266 rows, every affected row as jsonb, RLS on with no policy).
**★ `trg_transfer_groups_on_profile_delete` handled a CHAIN correctly on its first real use.**
"Seshd Crew" was created by coach_kai with 6 members, five of whom were being deleted in the same
statement. The trigger fires per-row BEFORE DELETE, so it handed the group along the chain as each
heir was itself deleted, and landed on `seshdreview` — the last live member. Verified after:
**orphaned member_ids 0**, orphaned posts/workouts/group_posts/follows/kudos all 0. That is the
invariant the Aug-29 work added to the sweep, and it held under the hardest input it will ever get.
Mo is not a member of that group and never was, so it is now a one-member group owned by the review
account; harmless, and useful if a future reviewer wants to see the groups feature.
**Also dropped, same day:** `demo_shift_backup_20260828`, `sharecode_rotation_backup_20260828`,
`orphan_image_backup_20260829` — all past the window they insured. The two `..._20260830` tables
are kept as the rollback path for the last demo shift; they are now the only thing that shift is
recoverable from, and the corpus they cover no longer exists, so they can go whenever.

## ★★★ APP REVIEW CLEARED (Mo, Aug 31 2026)
The long-standing blocker is gone. What that unblocks, and what it does NOT:
- **The pre-submission checklist below is now history**, not a to-do. Keep it for the next
  submission (a native change still needs a Mac day + a new review).
- **The demo corpus re-dating treadmill loses its original justification.** It existed so a
  reviewer opening the app saw a live feed; the reviewer is gone. It still needs a shift every
  ~3-4 days or the personas' muscle maps empty out — so this is now a product decision (keep and
  keep shifting / keep and let them go stale / wipe them), NOT maintenance to do by reflex. Ask
  before shifting again. Wipe recipe if chosen: delete `auth.users` rows with `%@getseshd.app`
  emails; profiles/posts/history cascade.
- **DMARC IS NOW `p=quarantine` — DONE Aug 31 2026, and the inferred safety argument was
  CONFIRMED first.** Mo checked the raw headers of a real Seshd email and saw `dmarc=pass`, which
  is the evidence this file kept asking for (the alignment had only ever been reasoned from the DNS
  layout). Live record: `_dmarc.getseshd.app` = `v=DMARC1; p=quarantine;`. Deliberately NO `rua=`:
  it needs a report-service address, the reports are raw XML, and publishing a personal address in
  DNS gets it harvested — add one via dmarcian/Postmark's free tier if reporting is ever wanted.
  `p=reject` is the remaining optional step; quarantine is most of the protection and, unlike
  reject, a false positive lands in spam where a user can still find it, which matters because
  password resets are the one mail that must arrive.
- **`getseshd.app` NOW RECEIVES MAIL.** It had no MX at all, so anyone replying to a Seshd email
  got a bounce. ImprovMX free forwarding (`mx1`/`mx2.improvmx.com`, priority 10/20, catch-all `*`
  alias) forwards everything at the domain to Mo's Gmail. No root SPF was added and none is needed
  — that is only required to SEND through ImprovMX; sending still goes through Resend on
  `send.getseshd.app`, which is a separate branch and untouched by any of this. DNS is hosted at
  **Vercel** (ns1/ns2.vercel-dns.com), not the registrar — that is where these records live.
- **Leaked-password protection is unchanged** — still a paid-plan feature.
- **The backup tables are NOT a size problem and never were.** Measured Aug 31: five tables
  totalling ~120 kB against a 5.5 MB schema (`tbar_fix_backup_20260819` was already dropped, so the
  earlier "six" was wrong). The only real cost is five advisor INFO notices. Drop them for
  tidiness, not for space — and note the two `..._20260830` ones are insurance for a shift that may
  still be re-run.

**⚠️ PRE-APP-STORE-SUBMISSION CHECKLIST (do these the day Mo says "submit"):**
(1) ~~Remove the tiny `d1 ·` boot-diagnostic line from the sign-in screen~~ — **DONE** (Aug 8,
bundle `2026-07-31l`). `setBootDiag`/`setSaveDiag` still WRITE `seshd_boot_diag` / `seshd_kc_save`
deliberately — invisible, free, and the only way to diagnose a boot that lands on the auth screen.
`pw_authdiag` asserts the readout stays gone (it seeds both keys so a survivor shows up loudly
rather than rendering blank and passing).
(2) App Review notes + demo accounts are already prepared in `appstore-submission.md`
(demo login `the App Review demo account (address AND password live ONLY in App Store Connect's review notes — see the credential-hygiene entry in CLAUDE.md)` (password NOT stored in this repo — it lives in App Store Connect's review notes only; see the credential-hygiene entry in CLAUDE.md)).
(3) **RE-DATE THE DEMO CORPUS.** The five personas' posts and workouts go stale on a clock, and a
reviewer opening a feed whose newest post is three weeks old sees an abandoned app.
**★★ THERE ARE TWO DEMO ACCOUNTS, NOT ONE, AND THIS FILE HAD NEVER MENTIONED THE SECOND.**
`seshd_demo` (Mo's own hotmail address, so he can sign in) sits beside `seshdreview` and is the
account he means by "the Seshd demo workout". It survived the Aug-31 persona wipe because that
statement targeted `%@getseshd.app`. Found only by listing every profile; a re-date that greps this
file for account names would have missed it, and it was **94 days stale**.
**★ DONE Sep 18 2026 — seshd_demo +94 days, seshdreview +4 days, and the two offsets are NOT a
matter of taste.** Each is the largest shift that keeps `max(dependent timestamp) + offset < now()`,
and the binding row is rarely the one you look at: for seshdreview it was a **kudos** at 21:08, not
a post. seshd_demo additionally had its `created_at` REBUILT from `workout_date` — it was a single
backfill blob dated 2026-06-15 for sessions spanning April to June, i.e. a finish time two months
after the session it describes, and `created_at` is what becomes `finishedAt` while `workout_date`
is the key the whole app buckets on.
**★ AND THE MIRROR TRAP FIRED FROM THE OTHER SIDE THIS TIME.** The documented version is "a persona
kudos on a recent REAL post goes future". Here it was the reverse: **a real user's kudos and comment
on a SHIFTED demo post**, which correctly did not move and so ended up predating the post they sit
on. Same fix (`post.created_at + least(3h, (now() - post.created_at)/2)`), and the same reason to
verify DATABASE-WIDE rather than persona-scoped — a persona-scoped check reports clean, because the
offending rows' owners are real users.
**★ THE THIN SESSIONS WERE THE REAL FINDING, AND MEASURING IS WHAT SURFACED THEM.** seshdreview's 27
"Coach Push/Pull/Legs" sessions were **3 exercises / 5 sets** — a main lift with one warmup and two
working sets, then two lifts of ONE set each. Fresh dates on a session that thin still shows a
reviewer an app nobody trains with. All 27 rebuilt to 6 exercises / 19 sets, plus a session dated
TODAY so History's top row and the 7-day muscle map read as an account in use.
**The invariant that made that safe to do mechanically: never RAISE an existing top set.** Every
added set on a lift that was already there is a BACK-OFF, so no PR is minted out of nothing and the
`personal_records` story stays shut; accessories climb with the session index so the Progress charts
slope. Asserted afterwards against the backup, not assumed: **0 raised, 0 lowered, 91 matched
(session, exercise) pairs.** `personal_records` itself was deliberately NOT touched, per the
standing note — it is off the reviewer-visible path and its `updated_at` trigger re-opens the
57-PRs class.
After: both accounts newest workout TODAY, seshdreview 6 workouts in the 7-day window covering all
13 trainable groups, ~5.9 exercises per session, and every name resolved through `getExEntry` before
it was written. Backup: `demo_backup_20260918` (110 rows, RLS on with no policy).
**★★ AND THE PHOTOS NEEDED A NEW ROUTE, PLUS ONE CORRECTION TO THE RECORDED ONE.** Neither demo
account had ever carried a post image. Uploading one needs the Storage API, which is unreachable
from a sandbox session, so the documented answer is a disposable edge function invoked from Postgres
via `net.http_post`. Two things that recipe did not cover:
  * **Embedding the bytes as base64 in the function moves them through the session's own context**
    (~180 kB ≈ 45k tokens for two images). It does not have to: commit the files under
    `public/bundles/`, let Vercel serve them, and have the function FETCH them. `bundles/*` is
    already in the OTA zip's `-x` list, so a file parked there cannot ride into a published bundle
    or trip `ota_assets_check` while it is staged. Delete it in the follow-up commit.
  * **★ `SUPABASE_SERVICE_ROLE_KEY` IS NO LONGER A JWT.** The runtime now injects the new `sb_...`
    format (41 chars), and Storage answers a bare `Authorization: Bearer` with
    **403 "Invalid Compact JWS"**. Sending the **`apikey`** header as well is what makes it work —
    so the orphan-image recipe recorded in Sweep #3 would fail today as written. The function
    reported the env var's SHAPE rather than its value, which is what named the cause in one run
    instead of a sequence of guesses.
**The images are GRAPHICS, not fabricated photographs** — a Seshd-language card built from the
palette tokens and Inter, and every number on one is read off the session it names (the seshdreview
card's 19 sets / 13,745 lbs equals both its `workout_history` row and its post's `workout` payload,
asserted). **The first render was thrown away for being false**: it claimed a deadlift PR with
"previous best 400" on a day when 405 was only MATCHED, six days after it was actually set. Checking
a card's claim against the account's own history is the same rule as reading a tile's label and then
checking the number answers it.
Storage paths are `{userId}/...`, so the account-deletion sweep finds them and the orphan check
resolves their folder to a live profile. The superseded card was DELETED through the API (a SQL
delete on `storage.objects` is refused by `storage.protect_delete()`, correctly), and
`upload-demo-images` is a 410 stub now — safe for Mo to delete from the dashboard.
**★ DONE Sep 13 2026 (+15 days), and the job is much smaller now that only `seshdreview` survives**
— 29 workouts, 2 posts, 2 group posts, 3 kudos. It had gone 15 days stale with **ZERO workouts in
the 7-day muscle-map window**, i.e. the reviewer's own Muscles Trained map would have been empty:
that is the failure this item exists to prevent, and it is invisible unless you query for it, so
**measure `workouts_in_7d` rather than eyeballing "the newest post looks recent"**. After: newest
workout today, 6 workouts in the window, and all 19 exercise names resolved through `getExEntry`
covering all 13 trainable groups. The mirror trap fired exactly as documented — three real kudos on
seshdreview's posts were left alone (correctly, they are a real user's) and so would have predated
the posts they sit on; re-placed inside `[post.created_at, now())` by construction. Backup:
`demo_shift_backup_20260913`. Previously shifted
**Aug 28 (+6 days, mid-review)** — with the review pending, the reviewer's own demo account had
drifted to the very edge of the 7-day muscle-map window, i.e. an empty "Muscles Trained" on the
account named in the review notes. Method notes that survive to the next shift: pick the offset so
`max(existing timestamp) + offset < now()` (a +6d was safe where +7d was not); `workout_history`
has BOTH `created_at` and `workout_date` — shift both; `group_posts` is guarded by
`trg_enforce_group_post_author_edit`, so act AS each author via `set_config('request.jwt.claims',…)`
in a DO loop (the documented tbar method), never by disabling the trigger; shift MESSAGES only
where BOTH parties are personas (a persona DM to a real user is part of a real conversation); and
the trap that produced two fix-ups this time — **a persona kudos on a RECENT REAL post goes FUTURE
under the shift, and "restore it from backup" is the wrong fix when its POST also shifted** (the
restore re-created kudos-before-post): the correct placement is the `[post.created_at, now())`
window. Verify after, DATABASE-WIDE not persona-scoped: nothing future-dated in any shifted table,
no comment or kudos earlier than its post. Backup: `demo_shift_backup_20260828` (249 rows — drop
it once review clears). pr_events/personal_records deliberately NOT shifted: not on the
reviewer-visible path, and touching `updated_at` re-opens the 57-PRs class.

**OPEN, as of Aug 16 2026 (agreed with Mo):**
- **THE ONE BLOCKER IS A MAC REBUILD.** Everything since the archived TestFlight build ships in the
  web bundle, so a `git pull && npm install && npm run build && npx cap sync ios` + archive picks it
  all up. Follow `submission-day-guide.md`.
- **Multi-photo posts are DEFERRED, deliberately.** A workout post carries exactly ONE photo, and
  `posts.image_url` / `group_posts.image_url` are single `text` columns. A second slot means a
  schema change, a carousel in PostCard and every group/feed reader, and multi-select in the picker
  — days of work touching every existing post. Ship one, see whether anyone asks for two.
- **The health engine is CLOSED (Mo, Aug 8).** Seven audit rounds; rounds 5-6 were fixing
  regressions from rounds 4-5. Don't reopen it without a specific reported symptom. One known,
  deliberate limit remains: when activity runs straight through the estimated night (03:00-07:00,
  no watch) the bedtime gate consumes those steps first and the chart under-draws — the headline
  is right and the endpoint pin absorbs it, same as it always did.
- **The visual work is CLOSED (Mo, Aug 9).** The lime pass and the post card finally got their
  independent look — a cold-context audit screenshotted the PR badge, top bar, rest bar and
  Discover cards in both themes. It found one real miss (History showed two PR badge forms on the
  same card, and in light theme the older one read as a disabled button) plus the rest bar's
  theme-dependent accent ring; both fixed. Mo reviewed the three remaining taste calls and rules
  the light-theme PR green and the exercise-detail PR tile FINE as they are. Do not reopen either
  without a new reported symptom.
- **The rest of the "make it feel less AI-generated" critique**: the post header, `PRTag`, set
  ledger and (Aug 17) the three repeated empty states are done; **less containment (fewer rounded
  cards) and a typography pass are still deliberately DEFERRED** — Mo's own call, to be discussed
  further before touching it, since it's the highest-risk piece (broad inline-style changes across
  a 25k-line single file with no CSS layer). The item to ignore in that critique is "add one or two
  deliberate imperfections" — brand quirks are a consequence of solving a specific problem a
  specific way, not a decoration you add on purpose.
- **THREE UNRELATED SCREENS SHARING ONE EMPTY-STATE TEMPLATE IS THE TELL, NOT ANY ONE INSTANCE OF
  IT.** A design critique screenshotted the real app and found the Workout tab's "Start your first
  program", Discover's "Find your crew" and the profile's muscle-balance block all used the
  identical recipe — centered icon-in-a-rounded-square, bold headline, muted subtext, one button —
  which is the single most recognizable "assembled from a component kit" signal in the whole app.
  Fixed by making all three DIFFERENT, deliberately: the Workout tab's card is now a left-aligned
  header row with inline actions sitting directly under Quick Start (it was competing with Quick
  Start as a second "start something" card, not just visually generic); Discover's dropped the icon
  entirely — it was a literal duplicate of the Groups tile's icon two rows above it — and replaced
  a passive sentence with a real "Share your profile" button wired to the same share flow the
  profile screen's own button uses; the profile's previews the actual feature (five colored,
  labeled bars, dimmed) instead of an unrelated floating paragraph. **When a generic-empty-state
  finding covers multiple screens, don't reskin the same template three times — give each one a
  construction that fits what's actually underneath it.** Also fixed in the same pass: the
  Discover "Friends Activity"/"Groups" tiles showed a static caption ("Weekly stats" / "Private
  crews") forever; they now show the real count once there's one to show. Sim: `pw_emptystates`.
- ~~NOT YET CONFIRMED ON DEVICE: the hold-to-reorder fix~~ — **CONFIRMED FIXED ON DEVICE** (Mo,
  Aug 16). The day editor's drag handle was `pan-y`, which hands WebKit the vertical axis; the
  symptom was iOS-only and could not be reproduced in Chromium at all. Worth remembering as the
  worked example of a reasoned-not-observed fix that turned out right — and of why `pw_reorder`
  now asserts the computed `touch-action` PROPERTY rather than trying to drive the gesture.

## ★★ GROUPS ARE CHATS IN MESSAGES (Dec 20 2026) — Instagram/Snapchat-style group chats
Mo: "it should work how Instagram or Snapchat groups work ... move that tab into the messaging
tab", then: "anyone can add people, but only people that are friends. It should have everything."
- **The rows are still `group_posts`.** That table already had text, private photos, workout cards
  and a reactions map, so no history moved and the finish sheet's "Groups only" share and
  SharePostHost's group send keep working untouched. `src/lazy/GroupChat.jsx` is the chat
  (`GroupChatView`), its info sheet, the people picker and `NewGroupView`. `GroupDetail.jsx` and
  Discover's `GroupsScreen` are DELETED; the Discover "Groups" tile is now a shortcut that opens
  Messages (`onOpenGroups`), kept so the seasonal `groups` mark slot still has a home.
- **"Friends" = you follow EACH OTHER (both accepted), not blocked** (mutual since v3, see below). That rule lives in the DATABASE, not the
  client: `enforce_group_creator_manages` (any member may add people THEY follow and rename; only
  the creator removes others) and a new `enforce_group_insert` trigger (same check at create).
  Role-sim verified in rolled-back transactions: unfollowed add refused, followed add allowed,
  non-creator removing someone refused, rename allowed, create-with-unfollowed refused.
- **Leaving goes through `leave_group(p_group)` (SECURITY DEFINER).** A leaving creator hands the
  group to the longest-standing live member, and after that handover the leaver passes neither half
  of the UPDATE policy's WITH CHECK — a plain PATCH would fail. It also needs definer rights to see
  other members' `profiles` rows (owner-only under RLS) for the heir lookup; run as the caller, the
  heir came back NULL and the handover silently did nothing (caught by the role-sim, not by reading).
  Returns `last_member` when nobody else is left; the client then offers Delete group (photos
  first, then the row — the creator branch of the storage policy reads `groups.created_by`).
- **Reactions go through `react_group_post` (atomic).** The old client PATCHed the whole reactions
  map, so two people reacting at once overwrote each other, and any member could rewrite anyone's
  reaction. The edit trigger now refuses a reactions change that touches anyone's key but your
  own — which means a pre-Dec-20 bundle's whole-map PATCH fails when someone else reacted since it
  loaded. Accepted: OTA moves everyone within two launches.
- **`group_member_state` (group_id, user_id, last_read_at, muted)**, owner-only RLS. Existing members
  were seeded "read up to now" so the switch did not light up old history. `group_inbox()` (invoker)
  feeds the Messages list: last message, unread (others' posts after last_read_at, 24h for a member
  with no row), muted. `group_read_state(p_group)` (definer) gives "Seen by" WITHOUT exposing who
  muted. The top-bar Messages badge adds group unread except muted groups.
- **Replies:** `group_posts.reply_to` (FK, on delete set null). Added to the author-edit trigger's
  content tuple so a non-author cannot repoint it; an insert pointing at another group is nulled.
- **Push:** `send_group_post_push_trigger` → `send-message-push`, which now branches on
  `payload.table === "group_posts"` and notifies every member except the author, muted members,
  anyone blocked either way, and anyone with message notifications off. Payload `type:"group",
  groupId`; App opens Messages underneath, then the chat. **The deployed function had DRIFTED from
  the repo** (it carried the BadDeviceToken host-retry the repo copy lacked); the new repo file was
  built from the deployed one and re-diffed after deploy (v16).
- **Overlay slot:** `chatGroupId` shares z65 with `chatPeerId`; `presentGroupChat` / `presentChat` /
  `presentProfile` / `dismissOverlays` all clear it — the invisible-overlay rule.
- **Long-press** is a 420ms hold (contextmenu on desktop) with onTouchCancel, per the stuck-swipe
  rule. Suites drive it with `dispatchEvent("contextmenu")` on `[data-bubble]`.
- **Not built, deliberately:** typing indicator in groups (typing_status is peer-keyed), per-message
  read receipts beyond "Seen by" under your last message, group photos/avatars (stacked member
  avatars instead), admin roles beyond the creator.
- **★ THE COLD-CONTEXT AUDIT (run before publishing) FOUND TWO HIGHS IN THE FIRST CUT, both fixed in
  migration `group_chats_v2_audit`:** (1) add/remove PATCHed the PHONE's copy of `member_ids`, so a
  stale list made the trigger see changes nobody asked for — a creator removing one person silently
  kicked someone another member had just added, and a non-creator's add was refused as a
  "removal". Membership now goes through `add_group_members(p_group, p_ids[])` /
  `remove_group_member(p_group, p_user)`, which lock the server row; the client sends only the
  delta and adopts the returned list. **Never write a whole array the client might hold stale.**
  (2) The author-edit trigger only checked content for NON-authors, and the UPDATE policy does not
  pin `user_id`, so an author could re-attribute their own message to another member (or move it
  between groups, back-date it). id/group_id/user_id/created_at/client_id are now immutable for
  everyone (verified: the finish-time re-share upsert still works, since it re-sends equal values).
  Also fixed: read position is stamped by the server (`mark_group_read`, not the phone clock);
  `group_inbox` returns the group itself so a just-added group appears (and its push opens) before
  the next full refresh; a poll that started before a local change no longer overwrites it
  (`localChangeAt`); photo signing is not cancelled by the 4s refetch; a failed send deletes the
  uploaded photo; rename/share check the row came back; `leave_group` counts only live co-members;
  `enforce_group_insert` keeps member order and pins `created_by`.
  **DECIDED (Mo, Dec 20): you can only add FRIENDS — people you follow who follow you back**
  (migration `group_chats_v3_mutual`, both follow rows accepted). A one-way follow of a public
  account is one tap with no approval, so it let anyone add any public user to a group. Enforced in
  both triggers; `addablePeople` offers following ∩ followers. pw_groupchat 6c2/8a red-proofed.
- **★ SECOND AUDIT (Dec 21, two cold-context Opus agents) FOUND ONE HIGH AND SEVERAL REAL ONES.**
  (1) **The creator could hand the group to ANYONE** — the trigger only stopped a `created_by`
  change by a NON-creator, so `update groups set created_by=<stranger>` gave a non-member, non-friend
  read access, posting, kicking and delete rights (proven by probe). Migration `group_chats_v4_creator_lock`:
  the creator may change `created_by` only while LEAVING and only to a remaining member, and any
  signed-in edit must leave the creator inside `member_ids` (the delete-account handover still
  passes: it removes the leaver and names a member). Same migration: `group_post_insert_guard` now
  also runs on UPDATE of reply_to/group_id, so an edit cannot quote another group's message.
  (2) **Legacy rows held `reactions = []`**; jsonb `||` APPENDS to an array, so every reaction on
  them vanished. `group_chats_v5_reactions_object` normalised them, added a CHECK that reactions is
  an object, and the RPC coerces; the client ignores a non-object too. (3) **Your own workout card
  was unreadable on dark themes** (HrStat/trophy paint C.red/C.sub/C.gold on the near-white
  C.primary bubble: 1.5-2.6:1) — it sits on a C.surface tile now. (4) `GroupChatView` had no `key`,
  so a group push opened over another group reused its draft/reply/read-marker; keyed now. (5) A
  removed/deleted group stayed in the inbox until a full refresh: `group_inbox` is authoritative
  and prunes `store.groups` (a group created on this phone after the request began is kept, and a
  reply with any row lacking a uuid is ignored). **This made four suites' stubs lie**: their
  catch-all answered `group_inbox` with `[]` or `[{}]`, so the prune removed every group — a stub
  that RPC-answers with an empty default cannot model an authoritative list; model the RPC.
  (6) A photo send whose reply was lost but whose row landed deleted the live photo: sends mint the
  id client-side and check before deleting. (7) Re-sharing a workout already in the group silently
  rewrote the old message's caption (the client_id upsert): it jumps to the existing one now.
  Smaller: group push routing clears overlays first; long-press swallows the follow-up click;
  rename restores a cleared name; mute refreshes the badge; temp photos are never "signed"; the
  draft survives opening a member's profile; the header's label names the group.
  **Accepted, not changed:** someone who blocked a member can still be added and can read that
  member's messages server-side (the client hides people you blocked, WhatsApp-style).
- **★★ THIRD AUDIT (Dec 22, two cold-context Opus 5.6 agents). The database half shipped first
  (migration `20261222_group_chats_v6.sql`, which WINS over the 20261221 file).**
  (1) **A replied-to message could not be deleted, and neither could its author's ACCOUNT.** The FK's
  `ON DELETE SET NULL` clears `reply_to` as an UPDATE on someone else's row, and the author-edit
  trigger refused it, aborting the whole delete (5.1.1(v)). **An FK action fires your triggers: any
  "only the author may change this" trigger on a self-referencing table must allow the cascade.**
  (2) INSERT trusted client `created_at` and `reactions`; the guard now owns both. (3) member_ids
  order and duplicates were rewritable (order decides the heir): normalised in the trigger. Caps:
  100 members, name 80, message 5000. (4) `delete-account` v7 sweeps photos in groups you already
  left (`group_image_paths_of`, service_role only). (5) `send-message-push` v17 fails CLOSED when the
  mute/block lookups fail. Verified by rolled-back role-sims plus one real throwaway deletion.
  **App half, guard `pw_chatresilience` (36 failures on the old build, run scenarios with ONLY=name):**
  - **Chat caches are keyed by user and emptied on sign-out (`chatCache` in App.jsx).** The next
    person on a shared phone saw the last one's draft and whole DM threads. A module-level cache for
    a new screen goes in `chatCache`, never its own `const`.
  - **DMs fetched the OLDEST 300** (`asc` + `limit`), so a long thread stopped showing new messages.
  - **`useStickToBottom` is the one chat scroller** (groups and DMs). Only an upward scroll of an
    UNCHANGED list unpins: a keyboard or a loading photo moves scrollTop itself and its event arrives late.
  - **An empty RLS answer is also what being removed looks like**: the chat asks whether the group is
    still ours before drawing "say hi". A failed load is an error with Try again, never an empty chat.
    One failed `/groups` read keeps the list (`null`, not `[]`).
  - `refreshAccessToken` is the one refresh for chat calls and the SAVED session beats the token prop.
    **Storage says "expired" as a 400 whose escaped JSON body names the exp claim**, not a 401.
  - A failed send stays as a "Not sent · Try again" bubble (survives leaving the chat); older pages
    load on scroll; polls are sequence-ordered; read marks count only when they succeed and only
    while the app is visible; blocked people are hidden in quotes, Seen by and reactions; each bubble
    has a screen-reader actions button; group workout cards carry `unit` and share `cardSetParts`
    with the feed card.
- **A post may only carry YOUR workout's id (`20261222_post_client_id_owner.sql`).** `client_id` is
  the session id, unique on `posts` (globally) and `group_posts` (per group), and readable by viewers,
  so another account could insert it first and your own share was refused. A trigger on both tables
  refuses a client_id that names someone else's `workout_history` row; one that names no row yet is
  allowed (a share can land before the workout does). Indexes and conflict targets are unchanged, so
  old bundles are unaffected. Driven both ways in a rolled-back probe.
- **★★ `public_profiles` WAS WRITABLE BY ANYONE (fixed Dec 22, `20261222_public_views_read_only.sql`).**
  Every earlier audit checked what the view lets people READ; nobody asked what it lets them WRITE.
  When a view bypasses RLS on purpose, revoke every write grant on it. Sweep step 6b watches it.
- **A deleted workout's id stays its owner's (`20261222_retired_workout_ids.sql`).** Undo finish & edit
  deletes the row and re-saves the SAME id, so for that gap someone else could have inserted it. An
  AFTER DELETE trigger records (id, owner) in `retired_workout_ids` (no client access) and inserts by
  anyone else are refused; it records nothing during an account deletion, or the FK would abort it.
  Known and left: a share code freed by deleting its program can be claimed by someone else, and a
  first-time import id is guessable by someone who knows the workout's exact time and name.
- **★★ THE WRITE-SIDE SWEEP (Dec 22, `20261222_security_sweep.sql`), all driven before and after.**
  (1) A coach the athlete had removed could set `revoked_at` back to null and read the log again:
  **a "may only change X" rule must also say which WAY X may change.** (2) comments/kudos INSERT never
  checked the post was visible, so blocked people and strangers could comment on (and push to) private
  accounts; the check is now `exists (select 1 from posts ...)`, which reuses posts' own RLS.
  (3) Clients chose `created_at`, so a post dated years ahead sat on top of Explore; the server owns
  it now (`server_owned_fields`). (4) Anyone could LIST every file in the photo buckets; public URLs
  need no SELECT policy, only listing/upsert/delete do. (5) No size limits on comments, posts or
  profiles. **When copying a visibility rule to a child table, copy it to INSERT as well as SELECT.**
- Guard: `pw_groupchat` (now 35 checks, incl. 1d just-added group listed, 6f-6h only the delta is
  sent and the server's list wins — red-proofed by restoring the whole-list PATCH: 3 failures;
  original 30 checks: inbox row + unread, bubbles, send writes and survives refetch,
  Seen by, react via RPC, reply_to + quote, add-people offers only follows, mute, leave via RPC, new
  group, Discover tile). Red-proofed: offering followers fails 6c/8a, a whole-map PATCH fails 4b.
  `pw_silentfail`, `pw_postimgdelete`, `pw_muse10` were moved onto the new flows; the
  postimgdelete stub's DELETE now answers with the row, since the chat treats `[]` (an RLS-filtered
  delete) as "not deleted".

## ★★★ THE FULL SECURITY CHECK (Dec 22 2026): what it found, and the rules it leaves
Three Opus reviewers (app, database, servers) plus one auditing the fixes. Guards: `pw_hardening`
(A-G) and `supabase/tests/attack_test.sql`.
- **A stored value spliced into a URL we request WITH A TOKEN is a request-forgery hole.** A group
  photo's path could contain `../`, so opening a chat called any endpoint as the viewer. Paths go
  through `storagePath()` in the app and a CHECK on `group_posts.image_url`.
- **Everything another person can write is cleaned at the network layer**: `cleanRows` in
  `sb.query`/`sb.rpc` (src/engine/clean.js). A new JSON column other people render needs adding there.
  A new raw `fetch` or realtime payload bypasses it, so call `cleanRow` yourself. `SafeBox` stops one
  bad card taking the app down. Maps keyed by exercise name need no prototype ("constructor").
- **The phone's data has an owner (`seshd_data_owner`).** Any path that signs someone in calls
  `claimDevice(uid, store)` first; guest mode calls it with null. A new per-account localStorage key
  goes in `clearDeviceData`, and if it exists ONLY on the phone, in `parkFor` too, or a session expiry
  followed by someone else signing in destroys it (that was photos and the live workout).
- **After every await that ends in a local write, check the person is still the same one**
  (`gone()` in loadUserData, `left()` in the queue flush, the refresh guards, INCLUDING failures).
- **A link's `type` is written by whoever made it**, so "recovery" earns no exemption. The reset
  screen uses its own token, never `session`, and shows which account it is for.
- `/api/ai` fails CLOSED when the quota counter errors. Sign-out is `scope=local`.
- **Mac day:** Capacitor iOS below 8.4.3 has a critical advisory (GHSA-rvm3-566m-v7fv). Bump
  core/ios/cli first, and do NOT make user-written text tappable before that build ships.
- **Check a GitHub ruleset by its effect, not its settings page**: `gh api repos/<owner>/<repo>/rules/branches/main`.

## ★ EXPLORE ON DISCOVER (Nov 18 2026) — strangers' public posts, and RLS decides who appears
`ExploreSection` (src/lazy/DiscoverScreen.jsx), above the leaderboard: recent `posts` from people
you do not follow, photo/PR posts first, newest first within each. **Who may appear is RLS's call,
not the component's** — `posts` returns a stranger's row only when their profile is public and never
across a block — so the local filter only removes self, followed (home feed), blocked, and stories.
A tile opens the post through `seshd:open-post`, the shared-link overlay, so kudos/comments/Report/
the author's profile all work with no second copy. No strangers' posts -> the section is absent, not
an empty box. The Public-profile copy in Settings now says posts can appear in Explore. Measured at
launch: 5 accounts, 12 public posts in 30 days, all from one person — expect it to look thin until
others post. Guard: `pw_explore` (red-proofed: a loosened filter leaks the followed and blocked
posts). Also fixed here: Discover's "Share your profile" link used `window.location.origin`
(capacitor://localhost on device) — now `shareOrigin()`.
**See all + richer tiles (Nov 22):** the strip is now 9 tiles (3x3), each with the poster's avatar
and "N exercises · duration"; **See all** (always shown when the strip is) pushes the Discover
sub-screen `explore` — `ExploreFeedScreen`, newest first, rich preview cards (author, time, caption,
photo, exercise list with top set, kudos/comment counts), paged 30 raw rows at a time by OFFSET.
`done` comes from a short SERVER page, never the filtered count (local filtering can shrink a page).
Strip and feed share `exploreKeep`/`useExploreSkip`.
**The feed rows are the REAL `PostCard` now (Nov 22, Mo: like and comment without opening the
post).** `handleKudos`/`handleComment` begin with `store.posts.find(id)`, so the feed MERGES its
posts into `store.posts` and adds their ids to the exported `pinnedPostIds` Set, which BOTH refresh
paths (the `loadUserData` wipe and `loadFeed`'s carry filter) keep, exactly like the open shared
post. Cleared when the screen unmounts. Handlers arrive as DiscoverScreen's `postHandlers` prop.
`pw_explore` drives kudos + an inline comment and asserts the WRITES; its after-refresh check waits
out the 30s refresh throttle and carries a `[control]` that the refresh ran. Red-proofed: without
the pin, kudos after a refresh writes nothing.
**The strip is a DRAW and both screens pull-to-refresh (Nov 22).** The 9 tiles are picked from the
newest 60 strangers' posts: not-yet-shown first, then photo/PR, shuffled within each group. The draw
is sticky (module-level `_exploreDraw`) so returning from See all does not reshuffle; only a pull on
Discover draws again. Shown ids are remembered in `seshd_explore_seen` (capped 300) so refreshes
rotate before repeating. See all stays CHRONOLOGICAL on purpose and its pull re-fetches page 0.
Discover's pull also runs `handleRefresh` (passed as `onRefresh`) and re-fetches the leaderboard PRs.
**Scar: a page-0 reload must REPLACE the rows, not dedupe against them** — the first cut deduped
and every pull-to-refresh emptied the feed; `pw_explore` caught it. Red-proofed: a draw that
ignores "seen" fails "none already seen".

## ★★ MUSE'S SECOND PASS (Nov 25 2026): THREE REAL, TWO NOT
Mo forwarded Muse's list unread with "check these are real bugs". Measured each before touching it.
- **★ "Est. start" MOVED MID-WORKOUT — REAL.** With no health data, `computeBodyBattery` estimated
  the morning charge from days since the last workout counted from NOW, so finishing a session
  flipped "trained yesterday" (74) to "trained today" (70) and that session was charged TWICE: once
  as a lower start and again as training drain, which is why the breakdown never reconciled. The
  estimate now runs AFTER the wake anchor and only sessions finished BEFORE the wake can move it
  (the start describes how you woke). `computeBodyBatteryTimeline` reads `bb.charge0`, so the
  chart inherits it. Guard: `sim_bbstart` (red-proofed: `74 -> 70`). Muse's "−10 for 28 sets" was
  the 01:50 session being pre-wake (counted in the start, correctly not as drain), and the 39 -> 49
  evening jump most likely came from the guest-migration noon stamp fixed Nov 23.
- **★ PRs 11 vs 3 — REAL, TWO DEFINITIONS.** Friends Activity counted the stored PR-event log
  (distinct names); History badged any session whose top set sat within 1% of TODAY's lifetime
  best (so old PR sessions lost their badge and a session merely matching your best gained one).
  **`prsBySession(history)` (engine/insights.js) is the one definition now**: the reconstructed
  running-max log (weight / e1RM / single-set volume, first time logged counts — the finish-time
  rule), keyed by sid, rebuilt from HISTORY because stored sids go stale when the guest migration
  re-mints them. History's per-exercise PR tags, the profile's unposted cards, the new-post picker,
  GroupDetail's picker and Friends Activity's own row all read it; Friends Activity counts the
  distinct lifts among the tags History draws. `sessionPRNames` has no UI caller
  left. NOT changed: EditHistoryModal still rebuilds an edited post's card from the stored-max
  rule, and friends' rows still count `personal_records.updated_at`. Guard: `pw_weeklyprs`, now
  seeded through `workout_history` and asserting History == Friends == 4 (old code: 3 and 3,
  equal and both wrong). History tags carry `data-history-pr`.
  **Open product question for Mo**: first-time-logged counts as a PR everywhere (finish screen,
  Wrapped, now both surfaces). A new user's first week therefore reads as many PRs.
- **★ "BLANK POSTS IN EXPLORE" — REAL, BUT NOT MISSING DATA.** Those were caption-less PHOTO posts
  whose image was still loading: a lazy `<img>` has no height until its bytes land, so the header
  sat on the action row. `PostImage` reserves a tinted slot while loading and falls back to
  `PhotoPlaceholder` ("Photo couldn't load") on error; it gates its own src through
  `safeMediaSrc` so `sim_mediasrc` stays structural. Guard: `pw_postimage` (held / 404 / released
  image; red-proofed at 4 failures).
- **★ THE COLD-CONTEXT AUDIT (run before publishing) FOUND TWO MORE, BOTH FIXED.** (1) The start
  still jumped at MIDNIGHT: pre-dawn the anchor is yesterday's 07:00, but days were counted back
  from NOW's date, so 00:00 added a day (74 -> 78, battery +3 with no rest). Counted from the wake
  date now; `sim_bbstart` §5, red-proofed. (2) The first cut summed per-session tags for Friends
  Activity, which un-did the 57-PRs dedupe (Monday + Thursday bench = 2). It counts DISTINCT lifts
  among the tags now; `pw_weeklyprs` asserts the distinct names History tags equal the count, and
  that an old PR keeps its tag after a later session beats it. Also: the captcha widget took its
  dark/light from the theme ID (`=== "dark"`), so every dark theme but Dark got a light widget — it
  reads `C.isDark`. **Known and left:** Wrapped and the Weekly Review still count the STORED
  prEvents log (same rule, different source — they diverge after edits/imports); a null
  `profiles.strength_sex` now beats a local choice whose PATCH has not landed (deliberate: falling
  back to local brought back the old false "male"; the 20s edit window covers the common case);
  `reconstructPrEvents` treats a legacy `done:undefined` set with reps as done where `workingDone`
  does not (prod has none).
- **NOT bugs:** the weekly "1/3" vs 2 sessions is days vs sessions (labelled so since Nov 23); the
  "UTC timestamps" were real `created_at` values (the noon-stamped one came from the pre-Nov-23
  guest migration) and `timeAgo` already clamps at 0.

## ★ THE WEEKLY REVIEW FAILED SILENTLY AND HAD NO WAY BACK (Muse's seventh pass, Nov 30 2026)
The Nov 29 label fix was right and not the whole story: on Monday alexlifts' `ai_usage` shows ONE
call, so the review DID try to regenerate, and nothing was written. The attempt key allowed one try
per app run and a failure left last week's review on screen under "next review today", with nothing
logged. **The cause of that one failure is unknown** — the proxy's errors never reached us — so the
fix is to make the next one visible and recoverable: `generateWeeklyReview` returns the HTTP status,
the effect reports failures to `client_errors` (source `weekly_review`), a `reviewRetry` nonce
re-arms the attempt (the sheet's **Try again** and the next foreground both bump it), and the header
reads "this week's didn't load" instead of promising today. Also `vercel.json` gives `api/ai.js`
`maxDuration: 60`, since a 1,000-token Sonnet reply can outlast a short default and a timeout fits
"call counted, nothing written". **Next time it fails, read `client_errors` for the status first.**
Guard: `pw_reviewretry` (red-proofed: the old code shows exactly Muse's "next review today").
**DECIDED (Mo, Dec 2 2026): dumbbells stay as Strong does it** — weight is per dumbbell, volume
counts it once (80×10 = 800), no "each" label. Do not re-raise it. **Also decided the same day: new
accounts do NOT auto-follow Mo's account.**

## ★ MUSE'S NINTH PASS (Dec 4 2026): FOUR FIXED, EIGHT NOT BUGS
Checked against live rows and edge logs before touching code. Guard: `pw_muse9`.
- **FIXED: Discover's two Follow buttons never read `store.pendingFollows`**, so a request to a
  private account (toast "Request sent") left the button on "Follow". The profile already said
  "Requested". They say Requested now and a tap does nothing. Not a duplicate risk: `follows` is
  unique, a second POST 409s. (dak's request was real, POST 201 at 03:12 UTC, and dak declined it
  at 04:28; that DELETE is why no row exists.)
- **FIXED: Weekly Review volume rounded to whole k** above 10k (95,470 → "95k" beside Friends
  Activity's "95.5k"); one decimal now. **The top-set tile now names the lift** (the stats already
  stored it).
- **FIXED, copy: the Volume map scale says "20+ sets / 0 sets"**, not "20+/wk". The Discover card's
  zero-follows caption says "Last 7 days" (was "Weekly stats", only shown when following no one).
- **NOT bugs:** (1) the first-load History volumes are the browser's cached copy from its last visit,
  replaced by the server copy on load; they differ only when workouts were edited elsewhere.
  (3) a workout sent to a group by Share → Send is a LINK card by design (privacy: a link, never a
  copy). (9/10) seshd_demo's Quick Workout is dated 9/18 in the database and no Discover surface can
  print "12/2" for it (timeAgo prints a date only past 7 days), so Friends Activity's 0 sessions is
  right: none of the followed accounts logged in the last 7 days. (11) the following count lag did
  not reproduce and ended correct. (12) a web reload opening on Home is the default tab, not lost
  state. (4) group description on Feed and a confirm on the group share picker are product calls.

## ★ MUSE'S EIGHTH PASS (Dec 2 2026): TWO REAL, FIVE NOT
- **REAL: the Weekly Review's numbers were right and its sentences were not.** The model only knew
  the PREVIOUS week from `priorCoaching` (the old review's text, written when one session existed),
  so it called a 3-session week "single-session"; and `recentSessions` mixes in sessions from before
  the window, so a Nov 24 lower day became one of "three straight lower sessions". Context now
  carries `priorWeekStats` (counted from history) and tags each session `inReviewedWeek`, and the
  prompt forbids reusing `priorCoaching` numbers. Guard: `sim_reviewgate` [ctx], red-proofed both
  halves. The 30% hamstring figure is real (`fatiguedMuscles`, the muscle map's Readiness tab).
- **REAL, label only: the streak said "1 wk · 2/3" with no unit** — now "… 2/3 days". And the three
  "this week" surfaces that are a ROLLING 7 days (Friends Activity, the Volume map) now say
  LAST 7 DAYS; only the streak is a Monday-Sunday week, and it says days.
- **NOT bugs:** per-muscle sets exceed total sets because compound lifts give helper muscles half a
  set (now said under the map); Training drain is hidden on a rest day because it is 0; the
  Explore photo tile is a photo post (it now also shows the workout name); the plate calculator's
  "225" is a grey placeholder, not a value. Dumbbells stay as Strong does it (Mo, Dec 2).

## ★ MUSE'S SIXTH PASS (Nov 29 2026): ONE LABEL, ONE KEY, ONE FORGOTTEN TIMER
- **"Weekly Review did not regenerate on Sunday" — the generator was RIGHT and the label lied.**
  alexlifts' first logged day is Nov 23, so on Sunday Nov 29 the `trainedForAWeek` gate (first day
  + 7) still held the review; ai_usage shows no call for that account that day, while Mo's account
  generated normally. Both the sheet header ("next review Sunday") and the profile button ("lands
  Sunday") hardcoded a day. `nextReviewLabel(store, now)` is the gate turned into a date: the later
  of "next Sunday after the current review" and "first day + 7", plus "after your next workout" when
  the week has no training (the generator skips that too). Guard: `sim_reviewgate` [next].
  **The weekly-review week key is SUNDAY-anchored** (`weekKeyFor`), unlike the streak and the
  Sunday push SQL, which are Monday-anchored. Different features, both deliberate; do not merge.
- **"." as the first key reset the distance to "0."** — the keypad's select-on-focus replaced the
  value before the decimal. A leading "." now keeps a WHOLE number already on screen (including the
  grey last-time hint, the stepper's own base); a value that already has a decimal is replaced as
  before. Guard: `pw_setkind` 1b (red-proofed: old code reads "0.5").
- **"25h 39m" on Explore was Mo's own Jul 25 card, a timer left running.** Display rule, not a data
  edit: `fmtWorkoutDuration` (engine/core.js) returns null over 5 hours (the importer's ceiling), so
  the post card shows "—" and Explore omits it. The real duration is unknowable, so the row stays.
- **Sessions vs days** on the weekly card is by design (it counts training days; Nov 23).

## ★★ A SET'S TWO NUMBERS ARE NOT ALWAYS LOAD × REPS (Muse's fifth pass, Nov 28 2026)
Three real bugs, one cause: every set stores `{weight, reps}`, and every volume/PR path multiplied
them as if it were a lift. A cardio row stores MINUTES + DISTANCE; a plank stores optional load +
SECONDS. So 15 + 10 cardio minutes added 25 lbs to a session's volume (2,315 vs a true 2,290), the
finish screen minted "Treadmill Run 15lbs" / "Rowing Machine 10lbs" as PRs, the feed printed the
run as "15×1", and a plank could only be logged as "0×60 reps".
**`setKindOf(name)` (engine/exercises.js) is the ONE answer: "lift" | "cardio" | "timed".** Cardio
is muscle Cardio/Yoga; timed is `TIMED_HOLDS` (Plank, Side Plank, Hollow Body Hold, Wall Sit, Dead
Hang, L-Sit). `isLiftExercise` gates: `sessionVolume`, `postWorkoutPayload` (the card still LISTS
cardio/holds, it just doesn't add them to volume or flag them PR), `getSetPRTypes`, `historyMaxPRs`,
`suggestNextSet`, `detectDeloadNeeded`, `reconstructPrEvents`, the finish-time PR loop, the
loadUserData PR rebuild, the coach-context and weekly-recap volume. A lift added later needs nothing;
a NEW volume or PR path must ask `isLiftExercise` or it re-opens this. Set COUNTS still include
cardio and holds — they are sets, just not pounds.
**Pre-fix data heals on load, not by migration**: server `personal_records` rows and stored
`pr_events` for a non-lift name are ignored/dropped on load, and the local prs maps are scrubbed of
them. The only two such server rows (Muse's) were also deleted, and her one shared card's frozen
volume corrected to 2,290.
**Keypad:** "." works on the DISTANCE field (it was blank, so 1.2 mi became 12), and the stepper
keeps one decimal there. A hold row's second box reads "sec" and its pad says SECONDS (steps of 5).
History prints a hold as "60s · 45s" / "25 lbs × 45s"; the post card derives the kind from the
exercise NAME, so cards shared before the fix read "15 min · 1.2 mi" too.
**Not a bug:** Friends Activity PRs = 1 was right. Run through the rule, her week holds exactly one
PR (Romanian Deadlift 200×8, up from 190×8); every other lift was a first log.
Guards: `sim_setkind` (engine, red at 10) and `pw_setkind` (keypad, plank label, card ledger, card
VOL; red at 7 with both controls green). Probe note: the card shortens 1,080 to "1.1k".

## ★ MUSE'S FOURTH PASS (Nov 28 2026): FIVE ITEMS, TWO REAL, ONE DATA, TWO NOT
Checked against alexlifts's live rows first. Guards: `pw_edithistory` (closes on Save; is_pr
recomputed), `pw_explore` (<1m), `pw_sheets3` (review header), each red-proofed against HEAD.
- **REAL: an edited card kept its header PR tag.** `posts.is_pr` is frozen at share time and
  EditHistoryModal rebuilt the exercises but never the post flag (`group_posts` has no `is_pr`).
  It recomputes `isPR`/`is_pr` from the rebuilt exercises now. Two cards were repaired by SQL
  (Upper A shared before the first-log rule had every exercise tagged; Lower A had `is_pr` with no
  exercise tagged). Backup: `stale_pr_card_backup_20261128`. **Friends Activity = 1 was RIGHT** —
  the only real PR that week was the RDL; the "badges" disagreeing with it were these stale cards.
  "The edit created another" was not supported: the edited leg press was a first log.
- **REAL: the edit sheet waited on 3-4 sequential server round trips before closing**, so it looked
  hung and Muse tapped Cancel. It closes right after the local save; the syncs finish in the
  background (closure values + module-level toast only).
- **COSMETIC: a 25-second session read "0m".** PostCard and Explore both print "<1m" now.
- **NOT A BUG, BAD LABEL: the Weekly Review is a once-a-week snapshot** written on the first open of
  a new week from the 7 days before it, and it said "Week of <Sun – Sat>" — so a review written on
  day one read as a stale summary of the week in progress. The header says "Covers <date-6> – <date>
  · next review Sunday". Open product question for Mo: whether a brand-new user should get a review
  on day one at all.
- **NOT A BUG: Push A missing from Home.** It was never posted (a guest-migrated session); unposted
  workouts live in History and your profile, never the feed.
- **★ THE WEEKLY REVIEW NOW WAITS FOR A WEEK OF TRAINING (Mo's answer to the open question).**
  `trainedForAWeek` gates generation on the FIRST logged session being 7+ local days old (local
  date keys compared at noon, so DST and a 23:00 session can't shift it). Guard: `sim_reviewgate`.
- **★ AND THE AUDIT OF CLOSING THE EDIT SHEET EARLY FOUND THE NEW BUG IT CREATED.** `onClose` is
  `setEditingHistory(null)`, which clears whatever edit sheet is open NOW. So the trailing
  `onClose()` at the end of a background save tore down a SECOND sheet the user had opened in the
  meantime, typing and all (measured in jsdom). The trailing calls are gone, and saves of the same
  session are serialised through `_saveChain`, because the early close also removed the `saving`
  guard that had stopped two PATCHes racing. `pw_edithistory` reopens the sheet mid-save and
  asserts it survives (red-proofed). **When a callback closes "the" sheet, check what it closes
  once there can be more than one.** The Explore strip tile now floors like the card, and a
  malformed-key check in `sim_reviewgate` was made able to fail (`"0bad"` sorts before real keys).

## ★ MUSE'S THIRD PASS + TAPPABLE NOTIFICATIONS (Nov 27 2026): TWO REAL, TWO NOT
Checked against the Muse account's live rows before touching anything.
- **REAL: a text-only post drew a gray broken-image tile.** New Post writes `type:"photo"` for a
  caption-only share too, and PostCard drew `PhotoPlaceholder` for any photo post with no image.
  The placeholder now shows only when the post has no caption either. No schema change (posts.type
  has no CHECK constraint; checked).
- **REAL: your own "Workouts" counted every card**, so that text post made it 5 beside History's 4.
  The header counts `type === "workout"` cards on your own profile; a foreign profile still says
  Posts and counts all of them.
- **NOT A BUG: share card 11,134 / 12,087 vs 12,785.** The PNG is built from `volumeRaw`, the same
  number the feed card uses (12,785 on the server row). The two lower numbers are frames of the
  finish screen's 1.1s count-up (`AnimatedNumber animateOnMount`).
- **NOT A BUG: Friends Activity PRs = 0.** All six lifts in that session were logged for the first
  time, and the first-log rule (Nov 26) makes a first log a baseline. pr_events has no rows for it.
- **Activity rows are tappable now (Mo).** A row about a post (kudos, comment, mention, a like on
  my comment, a reply) opens that post OVER Activity (z70 over z40), so Back returns to the list; a
  follow/coach row opens the person. Accept/Decline/Dismiss and the avatar stop propagation, and
  `SwipeToDismissRow` swallows a click within 400ms of a swipe. A tapped kudos/comment PUSH opens
  Activity and then the post on top (the push already carried `postId`).
- **Also fixed: ProfileScreen's merge deduped only posts it believed belonged to that profile**
  (`p.userId !== userId || !freshIds.has(p.id)`), so a post id could be held twice. Dedupes on id
  alone now. Found because the suite's stub returned my posts for another user's query.
Guard: `pw_notiftap` (red-proofed: placeholder=1, count=3, no rows on the old build).

## ★ A STRANGER'S PROFILE EMPTIED ON REFRESH (Mo, Nov 26 2026)
**Symptom:** open an account from Explore, pull to refresh, and it reads "0 Posts / hasn't posted
yet".

**Cause:** ProfileScreen merges that person's posts into `store.posts`. The refresh then wipes
`store.posts` down to PINNED ids, and since Nov 23 `loadFeed` only fetches people you follow. So a
followed or own profile came back and a stranger's did not.

**Fix:** the profile pins the posts it fetched while it is open (owner `"profile"`).

**`pinnedPostIds` is now an owner-keyed object, not a flat Set** (`add(id, owner)`, `clear(owner)`,
`has(id)`). The Explore feed clears its own pins on unmount. With one Set, closing Explore would
have unpinned a profile still on screen. The default owner is `"explore"`, so DiscoverScreen is
unchanged.

Guard: `pw_profilerefresh`, red-proofed (count=0 without the pin). Note that the post card shows the
USERNAME, not the display name, so match the author on the handle.

## ★ THE FIRST TIME AN EXERCISE IS LOGGED IS NOT A PR (Mo, Nov 26 2026)
It sets the baseline. Counting it made a new user's first week read "11 PRs" for nothing special.
One rule, applied at every place a PR is decided:
- the finish screen (`isFirstLog` in `finishWorkout`, so no hitPR and no prEvent);
- the live set badge and confetti (`getSetPRTypes` returns no types for a lift with no record);
- History, the profile cards, the pickers and Friends Activity (`reconstructPrEvents`, and so
  `prsBySession`);
- the edited-post card (`EditHistoryModal` now passes `prsBySession` names instead of the
  stored-max guess).

"Known" means ANY of the three maxes (weight / e1RM / volume) is above 0.

**The stored `pr_events` log still holds the old first-log rows, so they are filtered on LOAD**
(`dropFirstLogEvents(stored, appHistory)`), not rewritten on the server. The filter is idempotent,
and it also catches an old device that still appends them. That covers Wrapped, the Weekly Review
and the strength history, which read `store.prEvents`.

Guard: `sim_firstlog`, red-proofed at 5 failures. The running maxes still update on a first log,
so the SECOND session is judged against the first.

## ★★ NOV 24 2026: SEX LEFT BLANK, THE WRAPPED FOOTER, AND CAPTCHA PLUMBING (switched OFF)
- **A skipped sex no longer reads as "Male".** `loadUserData` resolved `strength_sex` with a hard
  `|| "male"`, so a user who skipped the optional field saw Male PRESSED on the Strength card. It is
  `me ? (me.strength_sex || null) : (sameUser ? prev.strengthSex : null)` now (the server row is the
  truth when present, so an old local "male" from the default is cleared too). Every READER still
  falls back to male standards itself; the card shows no toggle pressed plus "Pick one · male
  standards for now" (`data-sex-unset`). Guard: `pw_obsex` 2g, red-proofed.
- **The Wrapped "Share as image" carries the App Store footer.** The 1350px card is full, so the
  footer lives in the 1920 story frame: `wrapStorySVG(svg, { footer: true })` moves the card up and
  draws `appStoreFooterSVG` where the SESHD wordmark was. ONLY the outside share — the in-app Share
  to Story keeps the plain frame (an App Store ad inside the app is noise). Guard: `pw_sharecard` §4
  (1080x1920 + the link text), red-proofed against the old 1080x1350 share.
- **★ CAPTCHA IS PLUMBED AND OFF. Turning Supabase bot protection on before the bundle that sends
  tokens is on every phone LOCKS EVERYONE OUT.** `CAPTCHA_SITE_KEY` (Cloudflare Turnstile, PUBLIC
  site key; `VITE_CAPTCHA_SITE_KEY` or the literal fallback) is empty, and empty means byte-identical
  behaviour: no widget, no script fetched, no `gotrue_meta_security` (pw_captcha §A proves it).
  With a key: AuthScreen renders `CaptchaWidget`, `sb.setCaptchaToken` feeds
  `gotrue_meta_security.captcha_token` into signup / password token / recover / resend, and the
  username path sends `captchaToken` to `username-auth` (**v5**, source committed) which forwards it
  to GoTrue from the edge. Tokens are SINGLE-USE: every submit spends it and resets the widget, and
  the post-signup auto sign-in is skipped when captcha is on (it would reuse a spent token).
  `captcha_failed` maps to "The security check didn't go through." on all three paths.
  **Activation order, and it is load-bearing:** (1) Mo creates a Turnstile widget (domains
  spotr-drab.vercel.app + localhost) and gives the SITE key; (2) set the fallback, publish; (3) wait
  for phones to take it (two relaunches); (4) Mo signs in on device — Turnstile inside the
  `capacitor://localhost` WebView is UNVERIFIED here; (5) only then enable Authentication → Bot
  protection with the Turnstile SECRET, pasted only in the dashboard, never the repo.
  Guard: `pw_captcha` — builds its own dist with a test key on :8299 and fakes Turnstile; red-proofed
  two ways (tokens never attached: 5 fails; spent token re-sent: `["tok-1","tok-1"]`).
- **The Sunday streak push now judges last week against the target that applied THEN.**
  `streak_target_for_week(wk, cur, hist)` (plpgsql, mirrors `targetForWeek`; malformed entries are
  SKIPPED, never thrown, because one bad row would stop the job for everyone) is used by
  `get_streak_at_risk_candidates` for the previous week; this week keeps the current target, as the
  card does. Verified in SQL (raised-after-last-week -> old target, this week -> current, earliest
  `until` wins, junk skipped); live candidates unchanged (no user has a history yet).

## ★ SHARE CARDS BRING PEOPLE BACK, AND /p/ LINKS LAND NON-USERS ON THE APP STORE (Nov 22 2026)
Mo approved Muse's top growth fix: every shared image used to end at the app NAME, so a story or
group-chat post sold the workout and never the app. **`src/engine/sharecard.js`** owns it:
`APP_STORE_URL`/`APP_STORE_ID` (id6780334417), `appStoreFooterSVG` (copy + QR) and
`buildWorkoutShareSVG(summary, unit, dateLabel)`, the per-workout 1080x1350 card drawn from the
SAME `workoutSummary` the finish sheet renders, so the image and the screen cannot disagree.
- **"Share as image"** sits under `#workout-card` in the finish sheet's scroller (`data-share-image`),
  NOT in the two-row footer — `pw_finishcard` measures that footer. It is separate from Feed/Groups,
  which post inside the app.
- `shareSvgCard` grew a `text` argument; all three callers (workout card, exercise progress card,
  Wrapped) send the App Store link, which Messages shows as a tappable link. The progress card also
  carries the footer (its old "N sessions logged · seshd" line moved onto the muscle line).
- **The QR is STATIC path data generated once** (qrcode@1.5.4, EC level M) — a runtime QR library
  is ~25 kB to re-derive a constant. Regenerate it if `APP_STORE_URL` ever changes, or the QR and
  the text point at different places. Verified by DECODING the rendered PNG with jsQR, not by eye.
- **`/p/:id` now rewrites to `api/post-landing.js`**, a page for people WITHOUT the app (with the
  app, the AASA claim opens the app and this never runs). App Store button, Safari smart banner
  (`apple-itunes-app`, also added to `index.html`), and "View in browser" -> `/?p=<uuid>`, which
  the SPA's boot read now accepts alongside `/p/<uuid>`. **The preview is GENERIC on purpose** —
  same decision as `api/profile-og.js`: an unfurl must not publish someone's workout to every chat
  a link reaches. Do not look the post up there. A share CODE (`IGNITE-…`) gets "a program" copy
  and no `?p=` link. The landing page is a serverless function and is NOT in the OTA bundle — it
  deploys with the push.
- Guards: `sim_sharecard` (card numbers, escaping, footer, landing page incl. a hostile id) and
  `pw_sharecard` (the real finish sheet hands a 1080x1350 PNG + the link to a stubbed
  `navigator.share`; `/?p=` opens the post and clears the URL). Red-proofed: dropping the link
  text fails 1e, dropping the `?p=` read fails 2a/2b.
- **★ AND "VIEW IN BROWSER" WAS A DEAD END FOR EXACTLY THE PEOPLE THE PAGE EXISTS FOR (audit, same
  day).** A signed-out visitor landed on `/?p=<id>`, the post was FETCHED, and the no-session early
  return rendered only the welcome screen — the overlay lived in the main return. Measured, not
  read: `postFetched:1, showsPost:false`. `renderPostOverlay(signedOut)` is now drawn over
  `AuthScreen` too, read-only: every action and a "Join Seshd" button close it onto the sign-up
  screen beneath (every action needs an account). `pw_sharecard` §3, red-proofed at 2 failures.
  **Same lesson as the chat overlay: when adding an overlay, check EVERY return in `AppInner` —
  including the signed-out one.**
- **Not done, deliberately:** the finish screen's default is still the in-app Feed/Groups share
  (Muse suggested making the image the default — that is a product call, ask Mo); the Wrapped card
  got the link text but not the footer (its layout is full).

## ★ SETTINGS REGROUPED, AND A <button> CENTRES ITS TEXT BY DEFAULT (Sep 25 2026)
Mo, from his phone: "coaching and import are pushed off." They were `<button>` rows whose child
is a block `<div>` (title + subtitle), and **a button's default `text-align` is CENTER** — the
block inherits it, so the title centred over a left-hugging subtitle (measured on the old build:
Coaching's title 103px in from where it belongs, Import 32px). The one-line rows hid the same bug:
a lone child in a `space-between` flex row is only as wide as its text. `AppVersionRow` and
`HealthConnectRow` already carried `textAlign:"left"`; the rows written after them never got it —
**one guard that didn't get copied, fifth recorded instance.** Every settings row button now sets it.
**The sections, in order:** PREFERENCES · TRAINING (weekly target) · CUSTOM EXERCISES (only when
any exist) · PRIVACY (public profile + **Coaching**, since both answer "who can see my training") ·
NOTIFICATIONS · YOUR DATA (Apple Health, Import from Strong, both exports) · SUPPORT (app version,
feedback) · ACCOUNT (signed in as, sign out, delete). The old ABOUT section is **deleted**: it
hardcoded "Version 1.0 (beta)" beside the real `AppVersionRow`, i.e. a second, wrong answer to the
same question. Also fixed: the notification card's divider was `i < 3` from when it had four
toggles, so "New followers" and "Streak reminders" ran together.
**Then Mo, same day: "I meant like clicking Notifications opens the notification settings drop
down."** So Notifications and Custom exercises are DISCLOSURES now (`SettingsDisclosure`, the
Appearance picker's shape made reusable): Notifications folds into the PREFERENCES card and shows
"All on" / "N of 5 on" / "Off" when collapsed; Custom exercises folds into TRAINING and shows its
count. Both start closed and reset on every Settings close. Children are CONDITIONALLY rendered —
a `display:none` row can still be `el.click()`ed by a suite, which is exactly how the Appearance
picker's guard once passed on a build whose disclosure never opened. **Any suite that touches a
notification switch or a custom-exercise Remove must open the disclosure first**
(`[data-disclosure]`, `aria-expanded`) — `pw_switch`, `pw_customex` and `pw_reorderpersist` do.
The nav rows also dropped their bold titles and text "›" for the regular-weight + icon chevron
every other row uses. Red-proof for the disclosure half: rendering children unconditionally fails
"collapsed means absent from the DOM" at both widths.
**Guard: `pw_settingsrows`** — measures the INK of each row's first text node (a `Range`, not the
button's box, which is exactly where it should be on the broken build) against its CARD's 14px
inset, at 402 and 375px, and pins the section order. Red-proofed: reverting the `textAlign` fails
naming `["Coaching",103],["Import from Strong",32]`. It measures against the card rather than the
button because the Appearance disclosure is a padding-less button inside a padded row — correct,
and it reads as 0px against its own box.

## ★★ IMPORT FROM STRONG (Sep 23 2026) — and the 1,000-row cap it exposed
Mo asked for ways to beat the competition; importing an existing log removes the biggest reason
not to switch. Profile → Settings → **Import from Strong** (`src/lazy/StrongImport.jsx`, parser
and name resolver in `src/engine/strongimport.js`). Built against Mo's real export, which is
personal data and **never enters this public repo** — both guards use synthetic fixtures.
- **The format, measured:** `Set Order` is `W` warm-up / `F` failure / a number / **`Rest Timer`**,
  which is a TIMER SETTING, not a set. Duration is unreliable (forgotten timers 5h–125h, and "30s")
  so anything outside 5min–5h imports as unknown (0), and History now HIDES a 0 duration instead of
  printing "00:00". No unit column. Timed sets (planks) carry `Seconds`; they go into reps.
- **Rest timers are NOT imported, deliberately.** Seshd has no per-exercise rest setting, so they
  would be dead data. Say so rather than pretending.
- **★ NAME RESOLUTION IS TWO-PASS, BECAUSE `_exNorm` STRIPS PARENTHESES.** Strong names are all
  "Move (Equipment)", so every candidate was fuzzy and first-pass matching went 57% wrong-or-missing
  (Reverse Fly → a cable exercise, Smith calf raise → standing). Pass 1 compares with parentheses
  PRESERVED, pass 2 falls back to fuzzy, both through the real `getExEntry` — never a copy of the
  library. Synonym tables cover the rest (`MOVE_SYNONYMS`, `MOVE_EQUIP_SYNONYMS`).
- **★ NOTHING IS WRITTEN UNTIL EVERY NAME HAS AN ANSWER** (pick / create / skip). An unresolved
  name imports with no muscle and silently zeroes the muscle map — the demo-corpus scar.
- **Ids are deterministic user-scoped UUIDs** (hash of user+date+workout name), written as
  `?on_conflict=id` upserts in batches of 50 with one retry, so a second import rewrites the same
  rows. Only sessions the server CONFIRMED go into the local store and the notes.
- **Notes go to the PRIVATE `profiles.workout_notes`**, never the follower-readable exercises jsonb,
  and that PATCH is awaited BEFORE the refresh (loadUserData replaces workoutNotes).
- **★★ `workout_history` WAS READ WITH ONE QUERY, AND POSTGREST SILENTLY CAPS A RESPONSE AT 1,000
  ROWS.** Nobody had hit it; an import is the first thing that puts a user past it. Because
  `loadUserData` REPLACES history wholesale, a truncated read would have silently deleted the
  OLDEST sessions from the phone on every refresh — no error, the newest 1,000 look fine.
  `fetchAllPages` pages it in 500s. Any other table that can grow past 1,000 per user needs the
  same treatment before it gets there.
- **Known side effect:** after import, `loadUserData`'s PR self-heal bumps `personal_records` for
  every improved best, and the `updated_at` trigger stamps them NOW — so the importer's weekly PR
  count on Friends Activity can read high that week. The dated log (`pr_events`) is untouched.
**★ RENAMED "Import workouts" (Mo, Sep 26 2026): "so it doesn't look like we're targeting one
app".** The Settings row and the screen are named for the JOB now, but the parser still reads
Strong's CSV ONLY, so the first screen carries a plain supported list — Strong SUPPORTED, "Other
apps … aren't supported yet" — plus **Request an app**, which closes the importer and opens the
feedback sheet with "I'd like to import my workouts from: " pre-typed (never over a draft). A
generic name that silently refuses a Hevy file would be worse than the old specific one, which is
why the list exists. The wrong-file error dropped its CSV column list for plain English. Checks in
`pw_strongimport` §4, red-proofed at 3 failures. **★ UNDO IMPORT (Sep 26 2026), copied from Hevy's import page along with numbered export steps.**
The importer offers "Remove imported workouts" once any exist. **There is no separate record of what
was imported: the id IS the record.** Imported ids carry UUID version nibble **8**
(`strongSessionId`), and nothing else in the app mints one — `genUUID` and `crypto.randomUUID` are
both v4. Measured on prod before relying on it: 128 native rows all v4, 327 imported rows all v8.
`isImportedSessionId` is the one test; if any other code ever mints a non-v4 uuid for
`workout_history`, this feature starts deleting real workouts, so keep it v4.
**The PRs are the half that bites.** loadUserData takes the MAX of personal_records, history and
the in-memory store, so deleting rows alone leaves every imported best standing forever. The undo
recomputes the affected exercises from the REMAINING history (`historyMaxPRs` + e1RM/volume inline),
lowers the local maps, and **awaits** the personal_records upserts/deletes BEFORE the refresh, or the
refresh max-merges the stale server row straight back. Server deletes are counted from the returned
rows (an RLS-filtered DELETE returns 0 rows and raises nothing). Notes and pr_events for those ids go
too. Guard: `pw_strongimport` §7, red-proofed — an undo that skips the PR step fails exactly the two
PR checks (254 stays instead of the native 200), everything else green.
**★ HEVY IS SUPPORTED (Sep 26 2026), built against a REAL export** Mo made for the purpose (3
workouts, two on one day). `parseWorkoutExport` picks the parser from the HEADER, never the file
name. What Hevy does differently and what the parser does about it: **the unit is in the header**
(`weight_lbs` vs `weight_kg`), so the screen shows "Weights are in kg, read from the file" instead
of the picker; times are "26 Sep 2026, 17:52" and duration is end - start (same 5min-5h honesty
rule, so a 2-minute test session is unknown, not 2 minutes); two same-day workouts are separated by
start_time, which is part of the grouping key AND the id seed, so they get different ids; set_type
`dropset` -> `drop`. **`MAX_HOLD_SECS` (5 min) is new and shared with Strong**: Hevy's "Warm Up" is a
300s duration with no weight, which the old 30-minute cap imported as **300 reps of Warm Up** — a
bodyweight hold that long is a warm-up or cardio block, not a set, so it is skipped and counted.
Two resolver synonyms were added from the real file (`seated shoulder press|machine|dumbbell`);
"Cable Fly Crossovers" is deliberately left for the user, since which of the three cable-fly
angles it means is their call. Guards: `sim_strongimport` [hevy] (18 checks) and `pw_strongimport`
§8 (the real screen, a kg file). Red-proofed twice: removing the hold cap imports the Warm Up, and
dropping the header-unit line writes every row as lbs (`["lbs","lbs","lbs"]`) — a 2.2x error on
every weight that would otherwise look perfectly fine. **Fitbod etc. remain a parser job** — build
against a real file, never from memory.
**★ THE COLD-CONTEXT AUDIT OF UNDO + HEVY (Sep 26) FOUND THREE REAL ONES, TWO OF THEM MINE.**
- **Undo deleted FIRST and wrote the lowered PRs second, with a fallback that did nothing.** The
  PR upsert is a POST, and `queueWrite` only queues a POST that passes `idempotent:true` — it did
  not — so offline the write was re-sent once, thrown, swallowed, and the refresh max-merged the
  imported best (254) back in FOR GOOD while the toast said "Removed". Even a queued write could not
  have helped: the queue flushes on boot/reconnect, the refresh runs immediately. **Now the PRs are
  written FIRST and the undo stops, changing nothing, if any fails.** The reverse order fails safe:
  a lowered PR with imported rows still on the server is healed UPWARD by the next refresh, which
  rebuilds PRs from history. *When a write can only be undone by a max-merge, write the lowering
  first.* Also: partial deletes are counted from returned rows (a short chunk was reported as
  success), and the local history is filtered from the CURRENT store, not a click-time snapshot.
- **The hold cap this entry claimed was "shared with Strong" was not** — `parseStrongExport` still
  only had the 30-minute forgotten-timer cap, so a Strong "Warm Up" of 300s imported as 300 reps.
  The documentation was right about the intent and wrong about the code; one guard not copied again.
- **`pw_strongimport` §8's Warm Up check was VACUOUS**: "Warm Up" resolves to no library name, so
  without the cap it surfaces as a name to map and `answerAll` Skips it — the rows look right
  either way. It now asserts at the REVIEW that no `[data-import-row="Warm Up"]` exists and that
  the skipped-timed notice counts it. **A check on the final rows cannot see a bug that a
  "skip everything unmapped" test helper cleans up.**
- `parseHevyTime` now reads 12-hour exports (`5:52 PM` was 05:52, a negative duration) and zoned
  ISO as an instant. **The ISO check uses two instants with different offsets** — the single-instant
  version passed vacuously in a UTC sandbox, i.e. on the machine this repo tests on.
Red-proofed: 3 sim failures + 5 pw failures (7b's three and §8's two) on the old code, controls
green. Not fixed, deliberately: an exercise done twice in one workout merges into its first
position (volume right, order lost), and the undo's e1RM/volume recompute is an inline third copy
of loadUserData's formula (matches today).
**Guards:** `sim_strongimport` (parser/resolver, 41 checks) and `pw_strongimport` (the screen,
against a stateful stub that models the uuid/user_id constraints and the 1,000-row cap).
Red-proofed: reverting to a single history query fails "1,120 sessions" at exactly 1000; counting
refused batches as saved fails the notes check. **★ And the guard's first run failed on its own
probe, the documented overlay trap:** after the first import the profile UNDER the importer lists
twenty sessions containing "Cable Fly (Neutral)", `.first()` clicked one of those off-screen cards,
nothing was picked and the sheet covered the next button. It now clicks the match that
`elementFromPoint` confirms is on screen. **And the local "only what the server confirmed" filter
is invisible to any guard** — the refresh overwrites it — so the observable half (notes) is what
is asserted.
**★★ THE COLD-CONTEXT AUDIT RAN AFTER PUBLISHING (Sep 24) — the rule says before, and it paid out
anyway.** No data loss; three real fixes, each red-proofed on its own:
- **A Strong workout on a day already logged IN SESHD imported as a second session.** Native ids are
  random, so no id match can ever catch it; someone who ran both apps side by side doubled volume,
  streak and training load for every shared day. The review now names those workouts and skips them
  by default behind a `Switch` (it is a choice, not a rule — two sessions in a day are real). Keyed on
  the DAY because that is all the two apps share. Measured against Mo's own file: exactly ONE Strong
  workout is dated after his first Seshd session (2026-05-21 "PULL 1", 30s) and it falls the day
  BEFORE his nearest Seshd workout, so the day check does not flag it — told him, rather than widen
  the window into false positives for ordinary training.
- **A LOADED timed set became reps**: farmer's walk 100 lb x 60 s -> "60 reps" = 6,000 lb of volume
  and a 140 lb fake e1RM. Cardio with a distance did the same. Both are skipped now and COUNTED, and
  the review says how many; a bodyweight hold (plank) still imports as seconds-in-reps.
- **Strong's `D` (drop set) mapped to "normal"** although Seshd has a `drop` type.
Red-proofs: parser checks fail 4 ways on the old parser with the controls green; the overlap section
fails 5 ways with detection neutered, naming `["Native","Day 3"]` on one day. **And the first red run
CRASHED instead of failing** — a `getAttribute` on the absent switch timed out and killed the suite,
printing one FAIL and no verdict. A red-proof that crashes hides every check after the crash; the
reads are guarded now so the red run names all of them.
**Known and left, from the same audit:** `fetchAllPages` offset-pages, so a DELETE racing a load can
skip one row until the next refresh (harmless, and far better than the old 1,000 cap); a decimal
comma ("102,5") truncates if some locale exports it; and the notes PATCH is duplicated by the
prefs-sync effect's own durable write, so "notes didn't save" can be a false alarm.

## ★★ THE ONBOARDING WENT 8 SCREENS -> 2, AND THE DEAD QUESTION IS GONE (Sep 16 2026)
Mo: "Is the onboarding too long?" Driven end to end as a real new signup at 402x874 rather than
read, because the step count is computed (`introScreens + questions + maybe-follow + closing`) and
counting it from the source is how you get the wrong number.
**Measured BEFORE the cut: 8 screens, 9 taps** — 3 intro cards, 3 questions, a sex/age step, a closing card — plus
a 9th screen and a 10th tap when `suggestedUsers` is non-empty. And that is AFTER welcome + the
signup form, so a new user meets ~10 screens before they can log one set.
**★ THE LOAD-BEARING FINDING IS NOT THE LENGTH, IT IS THAT SCREEN 5 IS DEAD.** "How long have you
been lifting?" writes `answers.experience`, and the ONLY reader of `store.onboardingAnswers` in the
whole app is `recommendTemplateId`, which destructures `{ goal, experience, daysPerWeek }` and then
**never mentions `experience` in its body**. Grepped across `src/`: outside that dead destructure
the only hits are an unrelated AICoachModal field and a comment. So a question every new signup
answers cannot change one pixel of what they get — the `showGroupShare` dead-UI class in QUESTION
form, which `sim_deadui` cannot see because the setter IS called and the value IS stored; nothing
reads it. **When auditing a form, trace each field to a READER, not to a writer.**
**And `goal` is half-inert, which is only visible by enumerating the answer space.** Computed all
16 goal x days combinations: at **2 days and 4 days all four goals give the same program**
(`full3` / `ul4`); goal only changes the outcome at 3 days (strength -> sl5x5) and 5+ (muscle ->
ppl6). Days-per-week alone produces 4 of the 5 distinct outcomes. So the honest ranking of the
three questions is: days/week does the work, goal matters half the time, experience never.
**The other three screens are the intro cards, and their weakness is WHERE they sit**: a pitch
("Track every rep", "Know your body", "Coached weekly") delivered to someone who has already
downloaded the app and typed in a password. The person is sold; that copy belongs on the welcome
screen, in front of the signup form, where a pitch is still doing a job.
**What is genuinely earning its place:** the sex/age step (`strengthSex` drives the strength
standards in 5 call sites, `age` feeds `strength.js`; age is already optional), days-per-week, and
the closing card, which is the first moment the app says something back to you about YOUR answers.
**SHIPPED, on Mo's call ("dead question + intros to welcome"): 8 screens -> 4.** The `experience`
question is deleted outright, and the three intro cards were **MERGED INTO the welcome screen's
existing feature list rather than appended to it** — the app had TWO pitches that had already
drifted apart (the welcome list never mentioned the muscle map, recovery or the weekly review; the
wizard never mentioned the plate maths or that the data stays yours), which is the N-copies-drift
class in CONTENT form, and the fix is the same one the volume maths got: one definition. What
survives the wizard is goal, days/week, sex+age, and the closing card.
**Deleting the question meant deleting its READER's parameter too.** `recommendTemplateId`
destructured `{ goal, experience, daysPerWeek }` and never used the middle one; leaving it would
have been a parameter documenting a field that no longer exists. `answers` is now
`{ goal, daysPerWeek }` and the step layout is `[questions][follow suggestions][closing]` with no
`inIntro` branch. **`sim_undef` found the survivor** — the intro branch's own Continue button
outlived the branch — which is the deletion rule paying out again.
**★ THREE PLAYWRIGHT SUITES MATCHED ON THE DELETED COPY, AND EACH WOULD HAVE DEGRADED SILENTLY
RATHER THAN FAILED.** `pw_journey`, `pw_starterprog` and `pw_templates` all asserted
`/track every rep|main goal|Continue/` and looped while
`/main goal|been lifting|…|track every rep|know your body|coached weekly/`. Every one of those is
an **OR containing a dead alternative**, so the check silently narrows to whatever survives instead
of going red — and the walk-the-wizard loops would have kept spinning on screens that no longer
exist. All three now match only live wizard text. **When you delete copy, grep the SUITES for it:
an assertion ORed against a marker you just removed is a check that quietly stopped checking.**
**Activation context, and it is why the cut was justified on the dead question alone:** the sweep's
own step 7 baseline is **1 signup, 0 activated**, so there is no evidence onboarding costs anyone
anything. The argument for shipping this was that a question nothing reads cannot be worth a tap —
do NOT justify onboarding changes with a funnel nobody has.
**★★ AND THEN MO CUT IT AGAIN THE SAME DAY: "the first 3 pages could be merged into one." 8 -> 4
-> 2 SCREENS, 2 TAPS.** Goal, days-per-week and sex/age are now ONE form. The argument for
merging is that none of the three answers changes which questions follow — there is no branching
anywhere in this wizard — so paginating them bought pacing and nothing else, and a wizard that
splits a form across three screens is a form behind three taps of chrome. What survives is the
form and the closing card.
**The layout is dense BECAUSE STACKED FULL-WIDTH BUTTONS DO NOT FIT, and that was measured.**
Eight options at the old one-per-row size is ~500px of buttons before any label, heading or the
age field. Goal is a **2x2 grid**; days is a **single 4-across row** of one-character labels
(`2 3 4 5+`), which also reads as the scale it is. Measured after: **iPhone 16 Pro and Pro Max
overflow by 0px — the whole form fits** — and the iPhone SE overflows by 125px, where the three
REQUIRED fields are all above the fold and only the optional Age is below it.
**★ THIS SCREEN MAY OVERFLOW AND THE WELCOME SCREEN MAY NOT, AND THE DIFFERENCE IS STRUCTURAL.**
Onboarding has a real `overflowY:auto` scroller with **Continue in a STATIC footer outside it**,
so overflowing costs a scroll and can never strand the CTA — hit-tested at all three sizes, on
screen and reachable every time, including while disabled. The welcome screen has no scroller and
no footer, which is why a fourth row there was refused outright on 48px of margin. **Do not move
Continue into the scroller**, and do not reason from one screen's height budget to the other's.
**Auto-advance is GONE**, deliberately: with one form there is nothing to advance into until every
answer is in, and jumping the moment the last one is tapped takes the screen away from someone
still deciding whether to change an earlier answer. Continue is gated on goal + days + sex; age
stays optional and ungated, since it is labelled optional and only nudges the strength standards.
**★ AND THE CLOSING CARD SAID "a Upper / Lower program".** Of the seven templates exactly one
starts with a vowel sound, and it is the 4-day recommendation, so it is a common landing. **Fixed
by REMOVING THE ARTICLE, not by picking one** ("We've started you on **Upper / Lower**") — a
first-letter vowel test is wrong for a /juu/ name ("a Unilateral..."), and a sentence with no
article in it cannot be broken by a template added later. Found by reading the rendered screen
aloud, which is the standing rule and the only thing that catches this class.
**★★ AND THE THREE SUITES THAT WALK THE WIZARD NOW SHARE ONE WALKER — `build/ob_walk.mjs`.**
`pw_journey`, `pw_starterprog` and `pw_templates` each carried their own copy, so every wizard
change had to find all three, and the previous round had already caught two of them asserting on
copy deleted a day earlier. **Worse, and only visible once the loops were read properly: they
finished BY ACCIDENT.** Their continue-condition was `/main goal|days a week|bit about you/` and
the CLOSING card reads "…4 days a week" — so the loop kept running there purely because a phrase
it was never written for happened to appear, and that coincidence is the only reason "Let's go"
was ever clicked and the starter program ever reached the stub. The shared walker names the
wizard's screens explicitly (`OB_SCREENS`), checks it is still IN the wizard **before** clicking
so it can never tap a same-named button in the app proper, and answers ONE field per pass —
because `HTMLButtonElement.click()` on a DISABLED button dispatches nothing, so a Continue-first
walker taps a no-op until it runs out of iterations (the pre-merge version burned 20 passes on the
sex step exactly that way).
**It returns `{ clicked, finished }` and `finished` is the load-bearing half**, asserted by all
three suites: a fixture whose selectors stop matching leaves the form un-answered, Continue
disabled and the walk spinning, which otherwise surfaces six screens later as "no program on the
server" and points at the wrong thing. Red-proofed by making `formReady` also require age, so
Continue can never enable: it fails with **`finished=false clicked=["Build muscle","4","Male"]`**
— the three answers in and no way forward — while the "onboarding renders" control stays green.

**★★ AND THE SEX FIELD WAS REQUIRED, AND OFFERED TWO OPTIONS WHERE SETTINGS OFFERED THREE
(Sep 16 2026).** Mo: "should we add other? should we make it optional? should we call it something
different? what do other popular apps do?" Two real defects fell out of answering it, and the
second is one I asserted the OPPOSITE of before reading the code — see the correction below.
- **It was a GATE.** `formReady` included `!!answers.sex`, so a brand-new user could not reach
  their first set without a physiological disclosure. Only `goal` and `daysPerWeek` gate anything
  — they are the ONLY fields `recommendTemplateId` reads, so without them there is genuinely no
  program to start anyone on. Sex and age are not in that class: both only tune the strength
  standards, both are changeable in Settings, and both are marked optional identically.
  **★ CORRECTION (cold-context audit, Sep 17): "both have an honest answer for unset" was FALSE
  for sex, and the distinction matters.** Age really is null-tolerant end to end; sex is not —
  `loadUserData` resolves it as `me?.strength_sex || (sameUser ? prev.strengthSex : null) ||
  "male"` (App.jsx:20279) and every reader defaults the same way, so a skipper's store holds a
  positive `"male"` they never chose and the Settings `SexToggle` then renders Male as PRESSED.
  There is no "unset" state downstream. The marking is identical; the handling is not. Still open
  and NOT fixed — the honest fix is either to stop hard-defaulting in `loadUserData` (risky: that
  is the 28-key wholesale-replace function) or to make the toggle render nothing pressed when the
  value is absent. Raise it before anyone claims the field is fully optional.
- **★ ONBOARDING OFFERED TWO ANSWERS AND SETTINGS OFFERED THREE — THE N-COPIES-DRIFT CLASS, IN A
  FORM.** The Strength Score card's `SexToggle` has been **Male / Female / Other** for as long as
  `computeStrengthScore` has had its `sex === "other"` branch, which averages the male and female
  **bodyweight-aware** thresholds for a genuine neutral baseline (its caption even reads "neutral
  standards"). So the narrower answer set was the one every new user met, and the wider one was
  buried behind a card most people never open. **I told Mo "there is no third set of standards"
  before checking, and that was simply false** — it has existed the whole time. Read the engine
  before answering a question about what the engine can do.
- **`bodyType` IS THE HALF THAT STAYS BINARY, AND THE TWO FIELDS HAD TO BE UNCOUPLED TO SHIP IT.**
  There is no third body map (the female one is traced from licensed art over four rounds), so
  `onComplete` now writes `strength_sex` for all three answers and `body_type` only for
  male/female. An unset or "other" body type is already handled by `MuscleHeatmap`'s documented
  `bodyType -> strengthSex -> male` fallback. Writing `body_type:"other"` would store a value that
  column can never mean, and the server write used the raw `answers.sex` while the local `setStore`
  used the sanitised `oSex`. **Two spellings of one value in one function is how they drift.**
  **★ CORRECTION (same audit): "the old code did exactly that" was FALSE.** The pre-`8f84e19` form
  offered only `[["male","Male"],["female","Female"]]`, so `answers.sex` could never BE `"other"`
  and no shipped build ever wrote it — the drift was LATENT and would have activated the moment the
  third option landed. Worth correcting because it changes whether any live `profiles` row could
  hold `body_type:"other"`: **none can.**
- **The label is "Sex" (Mo, Sep 17) — it shipped as "Biological sex" for one day and that was the
  wrong noun the moment a third option existed.** With two options "Biological" did real work: it
  said the question is about physiology rather than identity. With Other on the row it stops being
  accurate — "Other" is not a biological sex — so the heading contradicted the control under it.
  Apple Health and Hevy, the two most-scrutinised precedents, both label it exactly **Sex** with
  Female/Male/Other for that reason. The "why we ask" work belongs in the caption, which it now
  carries.
  **★ AND THE RENAME WOULD HAVE SILENTLY TAKEN THE WALKER OFF THE FORM — VERIFIED, NOT ASSUMED.**
  `ob_walk.mjs` listed `Biological sex` BOTH in `OB_SCREENS` and as its form gate, so it was a
  FIELD LABEL doing a SCREEN's job. Driven with the new label against the old walker:
  **`finished=false clicked=[]`** — it answered nothing, Continue stayed disabled, and
  `pw_starterprog` failed six checks about the starter program, i.e. pointing at entirely the wrong
  cause. Both now match HEADINGS (`Let's set you up` / `Follow some lifters` / `You're all set`),
  which name the screens rather than their contents, and `OB_FORM` is threaded into the page
  evaluate rather than hardcoded inside it. **A walker must key on what identifies the SCREEN; a
  field label is content and will be renamed.**
  **★ AND `/Sex/i` IS A SUBSTRING OF "Biological sex", so the obvious assertion would have passed
  against the very build the rename replaced.** `pw_obsex` 1a/1b anchor with `/^Sex\b/im` and
  `/^Sex\s*\(optional\)/im`, plus a 1b2 that asserts the OLD label is gone. Red-proofed by
  restoring the old wording: **3 failures printing `Biological sex (optional)`**, every other check
  and both controls green.
- **What the comparable apps actually do, CHECKED rather than recalled** (my first answer to Mo
  got this wrong too): **Hevy** has a "Strength Level" feature comparing you per-exercise against
  **its own users** of the same sex, age band and bodyweight, with a percentile — and its Sex
  field is Male / Female / **Other**, where "Other" renders the **male** heat-map figure. That is
  byte-for-byte the resolution shipped here, arrived at independently. **Strong** (strong.app)
  has NO strength standards or percentile at all — PRs, e1RM and volume only — so the earlier
  claim that it does was wrong. The app whose feature set genuinely resembles ours is **Stronger**
  (a different product): 12 muscle groups, Beginner -> World Class, a body diagram that fills in,
  one overall Strength Score.
- **Ours vs Hevy's is a real design difference worth keeping straight:** Hevy scores against a
  LIVE SELF-SELECTED POPULATION (bigger n, but it drifts as their user base changes, and it can
  only say "you beat 63% of people"); Seshd scores against PUBLISHED Symmetric Strength
  weight-class standards, interpolated by actual bodyweight between anchors rather than a fixed
  ratio, across 11 lifts and 8 tiers — a fixed external yardstick that can say "Intermediate" and
  mean the same thing next year.
**Sim: `pw_obsex`** (22 checks) — the three options render, the field is marked optional, Continue
is ENABLED with sex blank (and nothing auto-selected one), skipping writes NEITHER column, "Other"
writes `strength_sex` and NOT `body_type`, and the binary path still writes both. Red-proofed as
**two separate mutations** because the fixes are independent: reverting `Onboarding.jsx` alone
fails 11 checks naming `{"text":"Continue","disabled":true}` and a walk stalled at
`["Build muscle","4"]`; reverting `App.jsx` alone fails exactly ONE — 3c — printing the offending
`"body_type":"other"`. Every `[control]` stayed green in both.
**★ AND ITS OWN "the field says what it is for" CHECK WAS VACUOUS FIRST.** It matched
`/strength standards/i`, which is ALSO in the form's heading sub-copy, so it passed against a build
with no caption at all. Anchored on the caption's own sentence now. *A phrase that appears twice on
one screen cannot prove which copy rendered.*
**★ AND THE STALE-BUNDLE SCAR, PAID AGAIN:** restoring both files from the scratch copies and
re-running the guard reported the mutation-B failure verbatim, because `cp` does not rebuild
`dist`. Rebuild after every restore, or the two runs you are comparing are not the two builds you
think.

**★★ AND "OTHER" NOW PICKS ITS OWN SILHOUETTE (Mo, Sep 17): "how about having people pick the body
map during onboarding if they choose others".** The cold-context audit of the two commits above
found the caption was making a promise the code did not keep — it read *"Sets your strength
standards and body map"*, and `onComplete` writes `body_type` only for male/female, so the ONE
option that most needed a say fell through `MuscleHeatmap`'s `bodyType -> strengthSex -> male`
fallback. A user picking Other was told that choice set their body map and was then shown the male
figure on the profile heat map, exercise detail and the Wrapped card, with the Strength Score
card's own toggle rendering **Male** as pressed. Every number was correct; the SENTENCE was false.
**The fix is the honest split rather than a reworded caption: these are TWO questions that collapse
into one for almost everybody.** A binary sex answers both. "Other" answers the standards — the
engine has a real third baseline — and reveals a conditional **Body map** row that hands the
silhouette back to the user. The sex caption stopped claiming the body map; the new row owns it.
**Four things constrain any future edit here, and each is a defect avoided rather than a
preference:**
- **The sub-question is OPTIONAL like its parent.** Left unanswered it still falls through to male
  — the pre-existing behaviour, never worse — so nothing on screen is false in any branch.
- **Picking a binary sex CLEARS a stale `bodyMap`** (`set()` does it), or switching Other -> Male
  leaves a sub-answer that silently outranks the sex just chosen.
- **`onComplete` re-validates `answers.bodyMap` against `male|female`** rather than trusting the
  wizard. It is the only writer of `body_type` on the signup path and that column has exactly two
  legal values.
- **The two buttons carry `aria-label="Male body map"` / `"Female body map"`.** They read "Male"
  and "Female" exactly like the sex row two lines above, so a screen-reader user tabbing the form
  would otherwise hear the same pair twice with nothing to tell them apart. The days row already
  sets a label for the same reason.
**`walkOnboarding` gained an optional `bodyMap` opt** (matched on aria-label, not text, for that
same collision) so the three suites that share it can drive the row.
**Guard: `pw_obsex` is now 40 checks**, red-proofed as **THREE separate mutations** because the
fixes are independent: deleting the row fails **6** naming the absent control and the missing
write; making `onComplete` ignore the pick fails exactly **2** and isolates beautifully — the patch
prints `"sex":"other","bodyMap":"female"` with no `body_type`, i.e. the UI captured the answer and
the write dropped it; removing the `formReady` gate fails exactly **2**. Every `[control]` green in
all three.

**★★ AND THE TILES NOW SHOW THE FIGURES THEMSELVES, NOT THE WORDS (Mo, Sep 17): "is it better to
have small pictures of the silhouettes instead of male female buttons" + "the real pictures maybe
colored green (as if all muscles are recovered)".** Right on both counts. The question is literally
*which of these two drawings goes on your muscle map*, so the drawings are the answer to it and the
words were a description of a picture the app already owns; and green is what `_readyColor`'s `t=1`
end looks like, so the tile previews the REAL screen rather than inventing a swatch. Front view
only — the back adds nothing here and two figures per tile halves each one. 104px, measured: at 84
the limbs stop separating.
**★ THE LAZY CHUNK IS THE WHOLE REASON IT IS A SEPARATE COMPONENT.** `bodyMapData` is **~109 kB
gzipped** and onboarding did not load it at all before this. A hook cannot be conditional, so the
condition has to sit at the COMPONENT boundary — calling `useBodyMapData()` in `Onboarding` itself
would make every new signup download the body map to render a wizard that never shows it.
`BodyMapPick` mounts only under "Other", and until the chunk lands the tiles render their labels
alone, so the row is answerable either way and never empty. Measured end to end: 0 requests before
the Other tap, 1 after.
**★ AND THE TILE BACKGROUND DELIBERATELY DOES NOT FLIP, WHICH IS THE OPPOSITE OF EVERY OTHER ROW
ON THIS FORM.** Goal/Days/Sex mark selection by filling with `C.primary` — an INVERTED ground. Do
that under a figure and you move both the muscle green and the silhouette grey (mixed from `C.bg`)
onto a surface neither was calibrated for. Selection is the accent ring plus the label instead,
which is also what every image picker does. Two colour calls came out of measuring rather than
eyeballing: the fill is **`C.green`, never a literal** (`#34d399` is 8.82:1 on the dark card and
**1.91:1** on the light one — the documented re-measure-every-hardcoded-colour-when-the-surface-
changes trap), and the ring is **`C.accentInk`, not `C.accent`**, because `accent` as a thin line
on a near-white card measures ~3.1:1, a hairline pass this repo has already been bitten by.
Measured after: green 8.82 dark / 4.98 light, ring 12.99 / 7.02.
**`bodyGreys` is now exported from App.jsx** rather than re-derived in the lazy file — it is
DERIVED from the palette so that a theme which does not exist yet gets its silhouette grey for
free, and a private copy would be a second answer the moment one is added.
**Guard: `pw_obsex` section 8**, which loops BOTH themes because a one-theme check cannot see the
hardcoded-colour bug at all. Red-proofed as three more separate mutations: a words-only fallback
fails **8** (naming `paths:0`; this entry said 6 before the audit counted it — the direction is
safe, but a number written from memory is still wrong), a hardcoded `#34d399` fails exactly **1** —
light only, at 1.91:1, with dark staying green — and hoisting `useBodyMapData()` into `Onboarding`
fails **2** (the chunk arriving before the tap). 8d asserts the two figures are DIFFERENT drawings,
not just that a figure rendered: two tiles both drawing the male glyph would satisfy "it renders"
and tell the user nothing, the same class as `pw_themes` asserting six distinct ghosts rather than
six indices.
**★★ AND THE AUDIT FOUND THAT TWO OF SECTION 8'S CHECKS COULD NOT SEE THE THINGS THEY NAMED.**
Both are now fixed and both are the documented "a check that cannot fail" class:
- **`8c` asserted `paths > 1`, and the SILHOUETTE ALONE IS TWO PATHS** (the fuse pass plus the solid
  pass), so a figure with every muscle deleted satisfied it. Measured on that mutation: 8c, 8d and
  8e all PASSED and only `8f` fired — reporting **"the muscle fill clears AA … 1.72:1"** when the
  real cause was that there were no muscles at all, i.e. a failure naming the wrong thing, which is
  the `pw_daysets` rep-chip lesson repeating. It counts MUSCLE paths now (`fill` equal to the last
  path's, `>= 8`) and asserts the silhouette's fill DIFFERS from them; red-proofed at
  `paths:2, muscles:2, bodyDiffers:false`.
- **★ NOTHING GUARDED THE ONE DECISION THE COMPONENT'S LONGEST COMMENT DEFENDS.** Every check in
  section 8 sampled the tile with NO silhouette selected, so the background the figure sits on was
  only ever `C.surface` — and the whole argument for not inverting the tile is about what happens
  when it IS selected. Mutating the component to `sel ? C.primary : C.surface` (what every other
  row on the form does) left the suite **FULLY GREEN** while shipping the green at **1.75:1 on dark
  and 3.43:1 on light** — dark WORSE than the `#34d399` literal this work was careful to avoid.
  `8g`/`8g2`/`8g3` tap a tile and re-measure; red-proofed at exactly those numbers, and 8g3 also
  caught the RING collapsing to **1.19:1 / 2.43:1**, which the audit had not measured.
  **A guard that only ever samples the resting state cannot protect a rule about the active one.**
**★★ AND A REJECTED DYNAMIC IMPORT WAS UNCAUGHT AND CACHED — PRE-EXISTING, NEWLY REACHABLE.**
`loadBodyMapData` stored the promise and never caught it, so one failed fetch of the ~109 kB chunk
threw `Failed to fetch dynamically imported module` into `unhandledrejection` AND left the REJECTED
promise in `_bodyMapDataPromise` for the life of the page — the body map could never load again that
session, and every later `useBodyMapData()` mount fired another rejection. Not introduced by this
work, but this row is now the FIRST screen a brand-new user can pull that chunk from, which is the
likeliest moment for a bad link; `pw_obsex` also counts `pageerror` as a failure, so a flaky chunk
would turn the suite red with a message about nothing. Caught now, with the slot CLEARED so the next
mount retries. Measured against a served dist with the chunk deleted: **1 pageerror + 1 unhandled
rejection without the catch, 0 with it**, row answerable either way.
**★ AND MY OWN RED-PROOF OF THAT WAS VACUOUS TWICE BEFORE IT WAS REAL — BOTH TIMES BECAUSE THE
FIXTURE NEVER BROKE THE THING IT CLAIMED TO BREAK.** `page.route("**/bodyMapData-*.js", 404)` did
not intercept the dynamic import at all (nor did a `/bodyMapData/` regex route): the `[control]`
line I added afterwards printed **`chunk responses: [200] | svg paths per tile: [11,11]`** — the
chunk had loaded perfectly in both the "before" and "after" runs, so both greens meant nothing.
Worse, my own fix had REMOVED the tell: reserving the slot height made the tile 153px whether or not
the figure arrives, so the number I was reading could no longer distinguish the two states. What
works is the audit's method — copy `dist`, delete `assets/bodyMapData-*.js`, serve THAT. **When a
red-proof stays green, add a control that proves the mutation reached the behaviour before
concluding anything about either.**
**★ AND THE SLOT NOW RESERVES ITS HEIGHT.** `Fig` returned `null` while the chunk was in flight, so
on a slow link the tile sat at **41px for 1.55s** and then became 153px, moving the Age field
**112px down** under the user's finger. A fallback that renders nothing still has to occupy the
space the real thing will.
**★ AND ITS LIGHT PASS RAN ENTIRELY IN THE DARK THEME UNTIL A CONTROL CAUGHT IT.** The loop was
measuring dark twice and passing, so the check written to catch a colour that fails on light could
never have caught one. A `[control]` now asserts the PAINTED background matches the theme asked for.
*A loop over two configurations is worth nothing until something proves the configuration changed.*
**★ CORRECTION (cold-context audit, Sep 17): the MECHANISM recorded here was wrong, and it is the
kind of wrong that misleads the next person to copy it.** This entry said flipping
`server.profile.theme` "does nothing, because `addInitScript` runs on EVERY navigation … and
re-seeded `theme:"dark"` each time". Measured: reverting the fixture to a hardcoded `theme:"dark"`
leaves the suite FULLY GREEN including the light control, because `loadUserData` takes the theme
from the stubbed profiles row and repaints — timed at **261ms**, well inside the 3000ms wait. The
negative control confirms the control itself works (pinning the server row to dark makes the light
pass fail at `painted rgb(11,11,14)`). The `?t=` param is kept because it makes the theme true from
the FIRST PAINT rather than from whenever `loadUserData` lands, which is real hardening against
battery load — but it is not what fixed the original vacuity, and the honest answer for what did is
the control. **A fixture change and a control landing in the same edit will get credited to the
wrong one unless each is reverted separately.**

**★★ AND THE AUDIT'S OTHER THREE GUARD FINDINGS WERE ALL REAL AND ARE FIXED:**
- **★ `OB_SCREENS` CONTAINED A STRING THAT IS NOT UNIQUE TO THE WIZARD — the exact class the
  rename commit exists to close, one step removed.** `"Follow some lifters"` is the onboarding
  heading AND a prefix of two lines of `MessagesScreen` body copy ("Follow some lifters in
  Discover first — …"). Unreachable today only because onboarding is an early return in `AppInner`,
  so the walker never sees another screen's DOM — but the moment it did, or if onboarding stopped
  early-returning, `OB_SCREENS.test()` would be true forever, `finished` would stay false, and all
  four consuming suites would fail with a message about onboarding pointing at entirely the wrong
  cause. Anchored to a whole innerText LINE now (`/^Follow some lifters$/m`), which the heading is
  and the sentence is not. **A heading is only a screen name if it is unique** — grep `src/` before
  trusting one.
- **`pw_obsex` guarded only the SERVER half of a fix whose failure mode was local/server DRIFT.**
  Every assertion read `server.profilePatches`; nothing read the store. Reintroduce the drift in
  the `setStore` direction and all checks stay green while the PHONE holds `bodyType:"other"`,
  which `loadUserData` then re-serves from `prev` forever on that device. It reads both now.
- **Nothing asserted Continue is DISABLED** — only that it is enabled. Deleting `formReady`
  outright left `pw_obsex`, `pw_journey`, `pw_starterprog` and `pw_templates` ALL green, because
  the walker answers the form fields before it ever looks for Continue. Section 7 is that negative
  control. **A gate needs asserting in both directions or it is not guarded at all.**

**★★ AND THE NEW CHECKS WERE WRONG TWICE BEFORE THEY WERE RIGHT, BOTH DOCUMENTED CLASSES:**
- **A SECOND TAP ON A CHOSEN SEX CLEARS IT** (the field is optional, and toggling off is the only
  way to un-answer). The first draft tapped Other by hand to check the row appears and then let
  `walkOnboarding` tap it again — which DESELECTED it — so the patch came back `sex:null` and the
  app looked like it had dropped the answer. Now pinned as checks 3a4/3a5 (a second tap clears the
  answer AND takes the Body map row with it) rather than left as an undocumented behaviour waiting
  to mislead the next reader.
- **★ `saveStore` PERSISTS ON A LATER TICK, SO A SINGLE READ OF `localStorage` RIGHT AFTER THE WALK
  MEASURES THE PRE-ONBOARDING SNAPSHOT.** Measured with a probe: at t+0 the persisted store read
  `strengthSex:"male"` — `loadUserData`'s hard default — and only at t+500ms did it settle to the
  real answer and stay. Three checks reported local/server drift **that did not exist**, i.e. they
  would have justified "fixing" an app that was already correct. `settledStore()` polls until the
  persisted string STOPS CHANGING rather than until the expected value appears — waiting for the
  answer you want makes a check unable to fail. `onboardPatch()` got the same treatment, because
  `onComplete` awaits `handleSaveProgram` (plus a 1200ms retry) BEFORE issuing the profiles PATCH.
  Same family as `pw_kbinset`'s one-pixel flake: **a fixed settle after an interaction is a guess
  about a mechanism you do not own.**
- **And the stub was unfaithful in a way that pointed at the app**: its profiles GET ignored its own
  PATCHes, so `loadUserData` fell through to the `"male"` default and the suite blamed the client.
  Fixed first, because a fixture defect must be ruled out before a finding is believed — but note
  it was NOT the cause here; the real cause was the timing above. **Fix the fixture, then re-measure
  before concluding anything.**

**★★ AND THE BATTERY THEN WENT RED ON A SUITE THIS WORK NEVER TOUCHED, FOR THE SAME REASON — SO
`pw_hideheader` IS FIXED TOO.** `pw_hideheader` 3b/3c failed at **112.09px against an expected
94.1** and passed alone, every time, reading exactly 94.0588. That is not a header that snapped; it
is a header still TRAVELLING. Its `settle()` was a flat `waitForTimeout(650)` commented
"MIN_TRAVEL_MS(460) + margin for frame jitter" — and a margin is only a margin on an idle machine.
Under the full battery the rate-limited rAF follower had not arrived, and 3c failed WITH it purely
because a less-collapsed header is less faded, i.e. one timing defect printing two findings that
both name the wrong thing. It polls for a resting value now (three identical reads, cap ~3s).
**The assertion is unweakened** — the band is still ±3px with `!atRest`, so a header that genuinely
snapped to 0 or 123 still fails; the poll only stops it reading one mid-flight.
**The general rule, third instance in this file: a fixed `setTimeout` after an interaction is a
guess about an animation you do not own, and this app has several that outlast the usual guess.**
The other two are `pw_kbinset`'s one-pixel flake and the workout header's own 340ms follower — the
SAME mechanism, which is the tell that the fix belonged in the suite rather than in a re-run.
**And the corollary that keeps earning its place: a false red under load is worse than no check,
because it trains everyone to re-run the battery instead of reading it.** When a suite fails in the
battery and passes alone, do not shrug and re-run — find the guess.

**★ AND THE WELCOME SCREEN'S HEIGHT IS THE CONSTRAINT ON EVER ADDING A FOURTH ROW — MEASURED AT
375x667, WHERE MY FIRST READING WAS WRONG IN A WAY WORTH RECORDING.** I reported to Mo that a
fourth feature row "broke the iPhone SE" and that I had caused it. Re-measuring both builds with
ONE corrected probe: they are **pixel-identical** (feature list 154px, Start Tracking bottom 648.8,
Create 706.8, Sign in 739.8 on BOTH). Nothing regressed. Two probe defects produced that false
alarm — the row matcher was TEXT-based and the trust claim had just moved into the footnote, so it
counted the footnote as a fourth row on a three-row build; and the verdict demanded every CTA be
above the fold UNSCROLLED, **which condemns the shipped screen too**. This screen DOES scroll (an
inner `overflow:auto` column with real capacity; `#root` is `overflow:hidden` but is not the
scroller), and scrolled to the end all three CTAs are hit-testable with 49px to spare.
**The real reason to refuse a fourth row is the scroller's ARITHMETIC:** one row costs 56px of
content and buys only **8px** of extra scroll capacity, so it eats 48 of that 49px margin and Sign
in rests at **665.8 against 667**. Technically reachable, and a 1.2px margin is the documented
failure mode (see the Arctic surface pick — a hairline pass is not a pass). **Any future
measurement here must SCROLL TO THE END; an unscrolled reading condemns the shipped screen and
tells you nothing.** Note the two longest new labels WRAP to two lines at 375px and cost zero
height, because each row is `alignItems:center` against a 40px icon chip that dominates a ~34px
two-line text block — so label length is free here and row COUNT is not.

**PARKED IDEAS (not scheduled — raise them when the moment fits):**
- **TO-DO LATER, from Muse's growth list (Mo, Dec 19 2026).** Ranked by what would move first-session
  activation (4 of 5 organic signups never logged a workout), which is the number that matters now:
  1. **The rating prompt has NEVER fired.** App.jsx looks for `Cap.Plugins.InAppReview || RateApp` and
     no review plugin is installed. Mac day: install one (e.g. `@capacitor-community/in-app-review`),
     then ask after a PR workout from the 3rd workout on, never on the first session.
  2. **Group join code.** Groups have no invite link or code, so a group can only grow by the creator
     adding people they already follow. A typed code (the share-code pattern, 8 chars, rate-limited
     redeem RPC) works on every installed build. A new `/g/` universal link does NOT reach installed
     builds until a new App Store build, because iOS caches the AASA at install.
  3. **Group search** on Discover (groups are private today, so this needs a public-group flag first).
  4. **Sign in with Apple** — required before any social login ships (Mac day; capability is ticked).
  5. **Apple Watch app / Live Activity rest timer** — native, Mac day, large.
  6. **Multi-week programs** (week 1..N with progression baked in) — real schema work.
  7. ~~More prominent "Share as image"~~ — **SHIPPED Dec 19 (`2026-12-19b`)**: `ShareCardThumb`
     draws the real share SVG through a `blob:` URL (safeMediaSrc rejects svg data URIs on purpose),
     keyed on the summary MINUS `captionDraft`/`photoDraft` so typing a caption does not rebuild it.
     `pw_sharecard` 1a2 asserts the thumbnail decodes at 4:5 (red-proofed).
- **The password screens — PARTLY SHIPPED Dec 14 2026 (from a design video Mo saw).** `PasswordField`
  (App.jsx, beside `NewPasswordScreen`, imported by AuthScreen) is now the ONE password box: a
  show/hide eye on all three fields (sign-in, sign-up, both new-password fields) and, on sign-up and
  the first new-password field only, a live "At least 8 characters" line that turns green once met
  ("reward early"; errors still wait for submit, "punish late"). The eye flips `type`, so AutoFill and
  password managers keep working, and it takes the press on `pointerdown` + `preventDefault` so
  tapping it does not blur the field and drop the iOS keyboard. Guard: `pw_passwordfield`
  (red-proofed: without the preventDefault, focus is lost on all three fields). Both new-password
  fields already carried `autoComplete="new-password"`, so the "iOS suggestion on the reset screen"
  gap noted earlier did not exist. **Still parked:** a built-in common-passwords list (UX only; the
  server rule stays the real one). **Skip, decided:** dots morphing into letters, sound effects,
  "privacy glass" (each needs a custom-drawn field that breaks AutoFill) and a strength meter.
- **A PAID STREAK RESTORE, Snapchat-style** (Mo parked this Sep 15 2026, the day he lost a 17-week
  run to a week of illness). The free half of it — one forgiven week per 13 — shipped that day and
  **he switched it off within hours, explicitly to leave room for this**: "just remove the Grace
  week for now, might do the paid version in the future instead." So the scope is now the whole
  thing rather than the second forgiveness, and the competitor it has to beat is nothing rather
  than a free grace. `STREAK_GRACE_EVERY_WEEKS = 0` is the switch, the walk's grace branch is still
  there and still tested, and `sim_streakgrace`'s `[grace]` sections pass `graceEvery` explicitly
  precisely so the mechanism stays red-proofed while switched off.
  **★ THE ARCHITECTURE IS THE WHOLE PROBLEM, AND IT IS WORTH KNOWING BEFORE ANYONE SCOPES THIS:
  THERE IS NO STORED STREAK TO RESTORE.** `calcWeeklyStreak` recomputes the entire run from
  `workoutDates` on every render, so "restore my streak" cannot be a row that says `streak = 17`.
  It has to be a stored EXCEPTION the walk consults — `{ week: "2026-W37", source: "purchase" }` —
  which is the same shape as `weeklyTargetHistory` and would live beside it. That also means a
  purchased restore is durable and idempotent by construction (re-walking gives the same answer),
  which is the property you want when money is involved.
  **Three things make it a later project.** (1) An iOS in-app purchase must use Apple IAP — 15%
  under $1M — which needs StoreKit, a native plugin, a Mac day and server-side receipt validation:
  more work than the feature. (2) It is the first thing in this app that would make a NUMBER
  purchasable, so the honesty rule that forgiven weeks do not increment `count` has to survive
  contact with someone who paid for them; if a buyer expects the number to go UP, the product and
  the number disagree and one of them has to give. (3) Seshd has one organic signup. Selling a
  streak restore to nobody is the definition of building the wrong thing first.
  **The cheap demand test needs no IAP at all** — and with grace off it gets simpler, because every
  broken streak is now a candidate rather than only the double-miss: count how often a run of real
  length dies on a single missed week. `workout_history` already holds everything needed; it is one
  query, no client change and no tracking. If almost nobody ever loses a streak they cared about,
  there is nothing here to sell.
- **Naps should count toward the Body Battery recharge** (Mo parked this Aug 1, from the Garmin
  comparison). `pickSleepBlock()` deliberately picks ONE main block and discards anything under
  `MIN_MAIN_SLEEP_H` (2.5h), so a real afternoon nap is thrown away — Garmin credits it. The
  ingredients exist: the sleep samples are already read and `stageMinutes()` can score a short
  block. The care needed is in NOT double-counting it against the daytime `restfulHourRecharge`
  (a nap hour is also a still hour), and in not letting a 20-minute doze read as recovery.
- **Recovery time advisor** ("22 hours until recovered", Garmin-style). Computable today from
  `sessionDrain` + `recoveryScore`; skipped in the Aug 1 round to avoid adding a fourth number to
  a screen that had just been decluttered.
- **Trainer tier (paid).** A client list in the Workout tab; tap a client to see their workouts and
  weights. Trainers are the one segment that reliably pays in fitness (they charge $50-100/session
  and TrueCoach/Trainerize live on $20-30/mo), and the VIEWING half is nearly free — workout_history
  and personal_records are already readable by an accepted follower, so it's mostly screens. Three
  things make it a later project, not a now project: (1) trainers pay for ASSIGNMENT and compliance
  (build a program -> push it to the client -> see if they did it), not read-only viewing, and
  that's the real build; (2) an iOS subscription for in-app features must use Apple IAP (15% under
  $1M, 30% above) — StoreKit, a native plugin and server-side receipt validation, i.e. a Mac day
  plus backend, more work than the feature; (3) it doubles the permissions surface before the
  consumer app has any users. **Cheap way to test demand first:** the app already mints share codes
  for programs and workouts — a read-only "share my log" code would let a trainer view a client's
  history with no subscription, no new access class and no Apple cut. If trainers use it
  constantly, build the tier.

**★ THE BRANDED AUTH EMAIL TEMPLATES AND THE "Seshd" SENDER NAME ARE INSTALLED (Mo, Aug 30) — and
here is how to re-verify the mail stack without a browser.** Direct HTTPS to supabase.co is blocked
from the sandbox, so drive the real auth endpoint through pg_net:
```
select net.http_post(
  url := 'https://zwsoxvekobvtvsphesef.supabase.co/auth/v1/recover',
  headers := jsonb_build_object('Content-Type','application/json','apikey','<anon key from the last bundle>'),
  body := jsonb_build_object('email','<address>'));
-- then: select status_code, content_type, left(content,300), error_msg from net._http_response where id = <id>;
```
**A 200 from `/recover` is NOT proof the mail sent** — the reset UI deliberately never surfaces
errors, and GoTrue answers 200 before SMTP resolves. Three things together are the proof, and all
three were checked on Aug 30: the auth log carries `user_recovery_requested` with `status 200` and
an EMPTY `error`; **`auth.users.recovery_sent_at` advances** (it only moves once GoTrue has handed
the message to SMTP); and the request `duration` is ~2.7s, i.e. a real SMTP round-trip rather than
the near-instant return of a send that never left. What this CANNOT prove is the part that only
exists in the delivered message — that the branded template rendered and the From name reads
"Seshd". That needs a human looking at an inbox; ask. **Mo did, Aug 30: the mail arrived and the
branding is correct.** So the whole chain is confirmed end to end — dashboard templates, sender
name, Resend SMTP, delivery to a real Gmail inbox — and this item is CLOSED. Re-test only if the
templates or the SMTP settings change.
**Do not fire this at a real user's address casually**: it puts a live recovery token in their
mailbox. Mo's own account is fine when he asks for it, and the link simply expires unused.

Not yet done / launch-blockers: Apple Sign In is required by the App Store if any social login ships (`OAUTH_ENABLED = { apple:false, google:false }`; the Sign in with Apple capability is already ticked on the App ID). **Email confirmation is ON** (Mo flipped it July 30, before opening the beta). Leaked-password protection is a PAID Supabase feature and is deliberately deferred — it's the single best remaining defence for tester accounts, so re-raise it when he's on a paid plan. **DMARC IS ALREADY LIVE — this was listed as open for weeks and was not.** Verified by DNS query Aug 29 2026: `_dmarc.getseshd.app` TXT = `v=DMARC1; p=none;`. The whole Resend stack checks out — DKIM key at `resend._domainkey.getseshd.app`, SPF `v=spf1 include:amazonses.com ~all` on `send.getseshd.app`, bounce MX at `feedback-smtp.us-east-1.amazonses.com`. `p=none` is monitor-only; the optional upgrade is `p=quarantine`, which is LIKELY safe here because DKIM signs as the From domain, but that was inferred from the DNS layout, not read off a real message header — confirm before enforcing. **Deliberately NOT upgraded while App Review is pending**: enforcement can only ever cause mail to be delivered less, and reset emails reaching testers matters more right now. Check the record before re-adding this as a TODO — `node -e "require('dns').promises.resolveTxt('_dmarc.getseshd.app').then(console.log)"`. **Branded auth email templates are INSTALLED and inbox-verified (Aug 30); the source lives in `supabase/email-templates/`** (confirm-signup / reset-password / change-email, plus `preview/*.png` and `_shared.md` with install steps) — they live in the Supabase dashboard, so no deploy. The SMTP **Sender name is set to "Seshd"** and a real reset email was delivered and checked by Mo on Aug 30, so this is CLOSED — nothing Mo-side remains here. Native Live Activity rest timer + home-screen widgets are Mac-side (App Groups capability already ticked for them). Share-to-Instagram-Stories directly would need a native Capacitor plugin (Mac-side).

### OTA UPDATES (@capgo/capacitor-updater, self-hosted — set up July 20, 2026)
Purpose: ship app-code updates to installed phones WITHOUT the Mac/TestFlight. Fully wired on
the code side; goes live after ONE more Mac build (see next-Mac-day checklist below).
- **Plugin**: `@capgo/capacitor-updater@^8.51.2` in package.json; config in
  `capacitor.config.json` → `CapacitorUpdater` (autoUpdate:true, updateUrl points at our own
  `/api/app-update`, statsUrl/channelUrl empty = zero Capgo-cloud calls). `main.jsx` calls
  `notifyAppReady()` (guarded global) on every launch — without it the plugin auto-reverts the
  bundle after 10s, which is the rollback safety net for a broken OTA push.
- **Endpoint**: `api/app-update.js` (Vercel function). The full publish recipe is in its header
  comment. Summary: build dist with real env → zip dist CONTENTS (index.html at zip ROOT) to
  `public/bundles/seshd-<ver>.zip` → set `LATEST_VERSION` in api/app-update.js → delete the old
  zip → push to main. Phones fetch on next launch, apply on the one after. "No update" reply is
  `{version:null}` (documented capacitor-updater self-hosted contract).
- **Force rollback**: point LATEST_VERSION back at an older published version (restore its zip).
- **HARD LIMIT**: OTA can only ship web-bundle changes. Anything needing a new native
  plugin/capability/entitlement still requires a real Mac build + TestFlight upload — and the
  FIRST build containing the updater plugin itself is exactly that.

### ★★ A FRESH INSTALL DOWNLOADED A BUNDLE IT ALREADY HAD — the "relaunch twice" bug (Sep 13)
Mo, on getting the Mac: "will need to put the updated version of the app so people don't have to
relaunch it twice after downloading." Two separate causes, and `cap sync` only fixes one of them.
- **Half one, the obvious half:** the store build was archived before weeks of OTA work, so a new
  downloader saw OLD code on launch 1. `npm run build` THEN `npx cap sync ios` bakes the compiled
  `dist/` into the archive and closes it. This is why the golden order is not optional.
- **★ HALF TWO, MEASURED IN THE PLUGIN'S OWN SOURCE: A PHONE THAT HAS NEVER TAKEN AN OTA REPORTS
  ITS VERSION AS THE LITERAL STRING `"builtin"`** (`BundleInfo.swift:111` — an empty version falls
  back to `ID_BUILTIN`), which can never equal `LATEST_VERSION`. So `api/app-update.js` offered the
  bundle to **every new downloader, forever**: ~500 kB fetched on launch 1 and applied on launch 2,
  for code the binary already contained. `cap sync` alone does not touch this — a freshly archived
  build still does the round trip on day one.
  Fixed with `BUILTIN_BUNDLE = { build, version }`: the plugin also sends `version_code` =
  `CFBundleVersion` (`CapacitorUpdaterPlugin.swift:262`), so the endpoint can tell that a builtin
  device at or past that build already carries `LATEST_VERSION` and answer `{version:null}`.
  **★ THE SUPPRESSION DISABLES ITSELF, AND THAT IS THE ENTIRE SAFETY ARGUMENT.** It is gated on
  `BUILTIN_BUNDLE.version === LATEST_VERSION`, so publishing any new OTA makes them diverge and
  every builtin device is offered the update again. A stale constant therefore costs a redundant
  download, never a missed one. **Do NOT "simplify" it to a bare build-number comparison** — that
  would strand every store install on stale code, silently, with the app looking perfectly healthy,
  which is far worse than the bug it replaces.
  **★★ AND THE CONSEQUENCE THAT MATTERS FOR ANY ONBOARDING OR FIRST-RUN CHANGE (asked Sep 18 2026,
  and the answer is narrower than the first one given): AN OTA MAY NOT REACH A SCREEN THAT ONLY
  SHOWS BEFORE THE FIRST BACKGROUNDING.** The first answer here was "fetches on one launch, applies
  on the NEXT", which is the folklore and is wrong about the apply point. **Read off the plugin's
  own iOS source rather than inferred:** `appMovedToBackground()` (`CapacitorUpdaterPlugin.swift`
  :4612) calls `installNext()` (:4494), which does `set(bundle:)` + `_reload()` — so a downloaded
  bundle is swapped in **when the app is BACKGROUNDED**, not when it is next launched. The plugin
  even says so in its own status string: *"update downloaded, will install next background"* (:4449;
  `shouldAutoSetNextBundle()` is true because `autoUpdate` is `true` rather than `onlyDownload`).
  `backgroundDownload()` fires at plugin load and on every foreground (:4553), and **`directUpdate`
  is absent from `capacitor.config.json`**, so `directUpdateMode` resolves to `"false"` (:3904) and
  nothing is ever swapped in mid-session — that part of the folklore is right.
  **So the population that gets the stale first-run screen is smaller than "every new downloader":
  it is whoever downloads, signs up and onboards in ONE UNINTERRUPTED SITTING.** Anyone who opens
  the app, lets the ~485 kB land, then presses home or swipes it away and comes back — before
  signing up — is already on the new bundle and sees the new wizard. It is still a RACE, not a
  guarantee: the download has to have finished before that backgrounding, which is a second or two
  on wifi and not assured on a bad cellular link.
  Measured the day this came up: `BUILTIN_BUNDLE.version` was `2026-09-10a` while the onboarding
  work (8 screens → 2, the sex field, the body-map picker) all shipped Sep 16-17, so the store build
  predated every bit of it. **The only way to make it certain is a Mac day** — `git pull && npm
  install && npm run build && npx cap sync ios` bakes the current `dist/` into the archive, and
  `BUILTIN_BUNDLE` is updated in that same commit. Ask this before assuming any first-run change is
  live: *can this screen render before the app has ever been backgrounded?* If yes, an OTA reaches
  it only by luck.
  **Update it on a Mac day, in the same commit as the archive.** Sim: `sim_otabuiltin` drives the
  REAL handler with the request shape the plugin sends, and spends most of its weight on the
  directions that must still update (older build, missing/garbage `version_code`, a device already
  on an older OTA). Red-proofed twice: removing the suppression fails checks 1-2, removing the
  version gate fails the fail-safe check, and every control stays green in both.
  **The fail-safe check is BEHAVIOURAL, not a regex over the source.** It writes a copy of the real
  module with `LATEST_VERSION` moved on, imports that, and drives it — a regex would only prove the
  gate is written, not that it governs the reply.
  **★★ AND THAT GUARD WAS REWRITTEN Sep 15 2026, BECAUSE IT SCORED THE DANGEROUS BUG BETTER THAN
  HEALTHY CODE — MEASURED, NOT INFERRED.** The endpoint has TWO legitimate states: ALIGNED (between
  a Mac-day archive and the next OTA publish, suppression live) and DORMANT (from that publish until
  the next archive, suppression disabled by its own fail-safe). A bundle ships with nearly every
  change here and Mac days are rare, so **DORMANT is the normal state** — and the original guard
  asserted the suppression against the REAL module, so it went red the instant an OTA was published
  and stayed red until a Mac day. On today's constants: **healthy code → 3 failures; code with the
  `BUILTIN_BUNDLE.version === LATEST_VERSION` gate DELETED (the strand-every-store-install bug) → 2
  failures.** A guard that rates the catastrophe as an improvement is worse than no guard, and its
  permanent red is exactly the noise that hides the next real one.
  Fixed by testing the suppression against a **synthetic ALIGNED module** — the mirror of the
  synthetic STALE one the fail-safe check already built — so checks 1-5 run on every invocation
  instead of only in the rare aligned window (strictly MORE coverage), while check 9 asks the real
  module the only question that has a single right answer in both states: *does it behave like what
  its own constants say it is?* Dormant now demands the bundle IS offered, which is precisely what
  mutation B breaks. Re-red-proofed: suppression broken → checks 1-2 fail with 8 and 9 green;
  fail-safe removed → checks 8-9 fail with 1 and 2 green. Two independent halves, two distinct
  signals. It also PRINTS the pending-Mac-day state as a NOTE rather than a failure.
  **The general rule: before trusting a guard, ask which states of the system it considers normal.
  One that can only be green in a state you are rarely in will be red by default, and a red that
  means "normal" trains everyone to ignore it.**

### The App Store frame generator is committed now (`build/appstore_frame.mjs`)
`build/shots.mjs`, which made the original four captioned screenshots, was **lost to a container
recycle** — `build/` is gitignored and it was never `git add -f`'d, the same way the first sim
battery was lost. Its replacement is force-added along with `build/assets/inter-latin.woff2`, so a
frame made next year still matches the ones already on the listing.
- **1284x2778 is deliberate and is NOT the phone's native size.** The 6.5" slot REJECTED 1290x2796;
  1284x2778 is accepted in both the 6.5" and 6.9" slots. A raw iPhone 16 Pro capture is 1206x2622
  and must be REFRAMED, not merely resized.
- **Crop the iOS status bar off a real capture.** The four originals were captured in Chromium and
  carry no clock, signal bars or battery; leaving them in is what makes a new frame look foreign.
  `cropTop` is in source pixels (145 for a full screen, or down to the sheet's own top edge for a
  sheet — found by scanning the left margin for where the dimmed backdrop gives way).
- **★ MEASURE THE INK, NOT "ANY PIXEL THAT DIFFERS FROM THE BACKGROUND".** The first pass read the
  headline as **148px** and it is really **~113px**: the lime glow behind it satisfied a
  differs-from-background test, so glow rows merged into the text band. A bright-ink test (r,g,b all
  > 150) excludes the glow and gives bands consistent across all four originals — eyebrow cap
  205-232, headline ascender-tops 299 and 422, subhead 594 and 663. Two independent derivations then
  agree: "Your body knows." measures 109 tall cap-to-descender AND 937 wide, which is Inter 800 at
  ~113px with -0.032em to within 1% **on both axes**. **When one measurement gives an implausible
  number, find a second axis that must agree with it** — width settled what height alone could not.
- Blocks are positioned by the top of their own INK via Inter's real vertical metrics, not by flow
  layout, so a headline that gains a descender cannot shift everything under it.
- `white-space:nowrap` keeps the author's line breaks exact, which means an over-long line would run
  silently off the canvas — the generator measures the rendered ink and THROWS instead.

**★ SUBMISSION MAC DAY — the checklist for the App Store build (agreed with Mo, Aug 9).**
An App Store build needs Xcode regardless, so anything native rides along for free that day. Do
these BEFORE archiving:
1. `git pull && npm install && npm run build && npx cap sync ios` — the golden order. `cap sync`
   copies the COMPILED `dist/`, so building first is not optional.
2. ~~Add `@capacitor/keyboard`~~ — **ALREADY WIRED IN CODE** (Aug 13): it is in `package.json` and
   `Keyboard.setAccessoryBarVisible({ isVisible: false })` is called at boot behind the platform
   guard, so step 1's `npm install` + `cap sync ios` is all it needs. (Why it matters: iOS puts a
   grey `‹ › Done` accessory bar above the system keyboard for web inputs — the last big "this is a
   website" tell. It does NOT affect the set fields, which are DIVs driven by the in-app NumberPad
   on purpose, but it is visible on exercise notes, custom rest seconds, search, chat, profile edit
   and sign-in. The plugin also gives keyboard-will-show events, which is what a focused field needs
   to scroll clear of the keyboard.)
3. Archive, upload, submit. Listing copy, screenshots, Support URL, review notes and the verified
   demo accounts (`appstore-submission.md`) are all already in App Store Connect.
**Step-by-step for Mo is in `submission-day-guide.md`.** The iOS project is **SPM, not CocoaPods** —
there is no `.xcworkspace` and no `pod install`; open `ios/App/App.xcodeproj`. **The archive's build
number is expected to read one HIGHER than what you typed** — the project auto-increments on
archive, so "I wrote 8 and it says 9" is correct, not a mistake. As of Aug 16 Mo had reached step 4
and had NOT submitted; the archived build predates the whole Aug 12–16 era and must be rebuilt.
Mo-side and NOT needing a Mac, worth doing first: paste the branded auth email templates from
`supabase/email-templates/` into the Supabase dashboard, and set the SMTP Sender name to "Seshd".

**★★ ~~THE MAC-DAY CAPABILITIES WERE NEVER COMMITTED TO GIT~~ — RESOLVED, and this entry is kept
only because the failure mode is worth remembering. ✅ `ios/App/App/App.entitlements` EXISTS, is
committed (`877b9fe`) and is referenced by `CODE_SIGN_ENTITLEMENTS` in BOTH build configs; it
carries `com.apple.developer.healthkit`, `com.apple.developer.associated-domains`
(`applinks:spotr-drab.vercel.app`) and `aps-environment`, and `UIBackgroundModes`
(`remote-notification`) is in Info.plist. Verified Aug 28. **One thing to confirm on the next real
build rather than assume: `aps-environment` reads `development` in the file.** Xcode normally
rewrites that to `production` when archiving for TestFlight/App Store, so it is probably correct —
but the APNs key here is PRODUCTION-ONLY, so confirm a push actually lands rather than trusting it.
The original Aug 23 report follows, and its lesson stands: a capability ticked in Xcode's UI and
not committed vanishes from the next build with nothing in the diff to show it.**

**(Historic, Aug 23, 2026 — now fixed.)** Mo deleted+reinstalled the app to test the fresh-signup
flow; afterward, neither the Health nor the push-notification permission prompt appeared, and
Seshd disappeared from Settings → Health entirely. Chasing it through a new manual "reconnect"
button (`HealthConnectRow`, Settings) got a real native error instead of a guess: **"Missing
com.apple.developer.healthkit entitlement."** The app literally isn't signed with permission to
touch Health data. Confirmed from the repo: **`find ios -iname "*.entitlements"` returns nothing,
and `project.pbxproj` has zero `CODE_SIGN_ENTITLEMENTS`/`com.apple.developer` references.** Every
capability from the original Mac Day checklist (HealthKit, Push Notifications, Background Modes,
Associated Domains) was ticked through Xcode's Signing & Capabilities UI on some Mac in July and
NEVER git-committed — it only ever existed as local, unsaved Xcode project state. If that state
was reset or the project re-cloned since, all four capabilities silently vanish from the next
build with nothing in the diff to show it, which is consistent with BOTH push and Health prompts
failing on the same test. **This cannot be fixed via OTA** — it's a native signing issue, not app
code; every OTA-shippable fix in the reconnect flow above is correct and simply can't reach a
permission the binary was never granted. Fix needs a Mac: reopen Xcode → Signing & Capabilities,
re-add all four capabilities, and — the part that was skipped last time — **commit the resulting
`.entitlements` file and the `project.pbxproj` diff to git before archiving**, so this can't
silently disappear again. As of Aug 23 this is unconfirmed-but-likely for Push/Background
Modes/Associated Domains too (same missing-commit root cause) — verify all four in the same Mac
session rather than doing this one capability at a time.

**~~NEXT MAC DAY checklist (one-time, activates OTA)~~ — ✅ DONE.** The installed build carries
`@capgo/capacitor-updater` and OTA is device-verified: six bundles shipped to Mo's phone on
July 29 alone. **No Mac is needed for app-code changes any more** — publish per the recipe in
`api/app-update.js` and it reaches installed phones after two relaunches. The Mac is now needed
ONLY for: a new native plugin/capability/entitlement, a build for App Store submission, or a
TestFlight build refresh once the current one nears its 90-day expiry. (Adding a new TestFlight
tester to the EXISTING build does NOT need a Mac.)

### MAC DAY — ✅ COMPLETE (July 19-20, 2026; historical checklist below)
Everything that needs a Mac, in the order to do it. Code/server side is DONE for all of these.

**Step 0a — set the last APNs secret (the `.p8` key file LIVES ON THE MAC):**
The APNs key was already created in a prior session and all other secrets are already set
(`APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC`, `APNS_ENV=production`). The one missing piece
is `APNS_PRIVATE_KEY`, blocked because the downloaded `.p8` file is on the Mac. On Mac day:
find the `.p8`, open it in TextEdit, and paste its full contents (BEGIN/END lines included)
into Supabase dashboard → Edge Functions → Secrets → `APNS_PRIVATE_KEY`. Do NOT generate a
new key in the Apple portal unless the file truly can't be found — a new key means updating
`APNS_KEY_ID` too. Pushes cannot send 200s from APNs until this secret is set.

**Step 0b — sync the native project (CRITICAL, do before any build):**
```
git pull
npm install
npx cap sync ios
```
This installs the plugins added while Mac-less: `@capacitor/preferences` (localStorage→native
persistence mirror — without it iOS can silently wipe user data), `@capgo/capacitor-health`
(ALL HealthKit reads: HRV/RHR/sleep/steps for readiness + body battery),
`@capawesome/capacitor-badge` (app-icon unread badge), and `capacitor-secure-storage-plugin`
(auth session tokens in the iOS Keychain — boot migration moves existing sessions out of
localStorage/Preferences automatically). The JS already calls all four behind guards; they
no-op until this sync runs. Nothing works health/persistence-wise without this step.

**Step 1 — Xcode capabilities (target → Signing & Capabilities → +):**
- **Push Notifications**
- **Background Modes** → check *Remote notifications*
- **HealthKit** (required for the health plugin; no background delivery needed)
- **Associated Domains** → add `applinks:spotr-drab.vercel.app` (universal links — the
  AASA file is already live at /.well-known/ and AppDelegate already handles the callback;
  only this entitlement is missing)
- (Only if/when social login ships: **Sign in with Apple**)

**Step 2 — Launch screen:** LaunchScreen.storyboard → background `#0a0a0a`, centered logo
(source art in `assets/`; `npx @capacitor/assets generate` can regenerate icons/splash from
`assets/icon-only.png` + `assets/splash*.png` if preferred). Info.plist permission strings,
portrait lock, and the app icon are already committed — no Xcode work needed for those.

**Step 3 — device test (physical iPhone; simulator can't do APNs or HealthKit):**
1. Build to device. Open app → accept push prompt → check `profiles.push_token` fills in.
2. From a 2nd account: send a DM → push arrives with the sender's name, app icon shows an
   unread badge count, tapping opens the right chat, badge clears when the app foregrounds.
   (For a direct Xcode debug build set `APNS_ENV=sandbox` in Supabase secrets; TestFlight
   uses `production`.)
3. Connect Apple Health when prompted (readiness/body battery should switch from estimated
   to real HRV/sleep within a day of data).
4. Paste a `spotr-drab.vercel.app/u/...` profile link into Notes/iMessage and tap it — it
   should open IN the app (universal link), not Safari.
5. Kill + relaunch the app — workout history must survive (Preferences persistence mirror)
   AND you must still be signed in (session now lives in the iOS Keychain).
6. If pushes fail: Supabase Edge Function logs → 401 = `WEBHOOK_SECRET` mismatch; an
   `api.push.apple.com` error = APNs key/entitlement pairing wrong.

**Step 4 — TestFlight:** archive, upload, add Mo as internal tester.

**★★ THE MAC DAY LIST AS OF NOV 23 2026 — read this first, it supersedes the order below.**
1. **Rebuild the store binary from current `main`** (`git pull && npm install && npm run build &&
   npx cap sync ios`, archive, submit) and set `BUILTIN_BUNDLE` in `api/app-update.js` to the new
   build number + `LATEST_VERSION` IN THE SAME COMMIT. The store build predates the 2-screen
   onboarding, the sex/body-map field, Explore, share cards and the signup/confirm fixes, and a new
   downloader who signs up before first backgrounding the app sees the OLD first-run screens.
2. **Confirm `aps-environment` is `production` in the archived build** and that a push lands on a
   TestFlight install (the key is production-only).
3. **OTA bundle SIGNING** — a private key held off-repo, public half compiled into the binary. The
   checksum is integrity only; signing is what protects the OTA channel from a compromised GitHub
   account (ranked #1 future risk).
4. Optional experiments, only with a phone in hand: interactive keyboard drag-to-dismiss (private
   `WKChildScrollView` swizzle), Live Activity rest timer, home-screen widgets, Apple Watch app,
   video posts, direct Instagram Stories share, Sign in with Apple (required before any social
   login ships).

**★ NEXT MAC DAY — TOP OF THE LIST (rewritten Sep 3; the Aug 31 version of this item was wrong).**
The old entry said `Keyboard.resize:"none"` is a Mac-day item and "not OTA-able". **Both halves are
false**: `setResizeMode` is a JS-callable plugin method (`KeyboardPlugin.m:11`), and it was tried
OTA twice on Sep 3. See the two `resize:"none"` entries above for what happened. What actually
belongs on a Mac day is ONE line, and it is not that:

**1. ~~`Keyboard.autoBackdropColor: "dom"`~~ — NO LONGER NEEDED (Sep 4). It was the fix for the
black box while KEEPING the webview shrink; `resize:"none"` removed the shrink, so the box cannot
occur and Mo confirmed it gone on device in `2026-09-04a`. The key stays in
`capacitor.config.json` as insurance — it is free and would matter again if `none` were ever
reverted — but do NOT schedule a Mac day for it. **There is now no outstanding Mac-side keyboard
work at all.**

**2. What "like Instagram" actually needs, and it is mostly NOT a Mac job.** Two separate pieces:
  * **The app riding up smoothly with the keyboard** = `resize:"none"` + `KB_SAFE_INSET` (both
    already in the tree, the first switched off) **+ a FOCUS SHIM that does not exist yet**: on
    focus, scroll the field's own scroller until it clears the keyboard, and pad that scroller so
    its last row can still get there. All three are OTA — no Mac. The blocker is verification, not
    packaging: this repo has no WebKit engine and no software keyboard, so it can only be judged on
    a device. Do it WITH the phone in hand and check the screens the audit measured as worst — a
    live workout's per-exercise notes, Edit History, ProgramDetailView's notes.
  * **Dragging the keyboard down with your finger** = genuinely native, genuinely hard, and NOT a
    line of config. `scrollView.keyboardDismissMode = .interactive` on a `CAPBridgeViewController`
    subclass does nothing here, because Capacitor sets `bounces = false` and body is
    `position:fixed; overflow:hidden`, so the outer `WKScrollView` never pans; every real scroll is
    a DOM container backed by a PRIVATE `WKChildScrollView` whose `keyboardDismissMode` is not
    exposed. Reaching it means swizzling a private WebKit class by name. Budget it as an EXPERIMENT,
    not a fix, and do `autoBackdropColor` first since it colours the exposed strip anyway.
**Sequence as it actually played out: (2a) shipped OTA on Sep 4, device-confirmed, and it removed
the black box as a side effect — so (1) never had to happen. (2b) remains an experiment nobody has
asked for since.**

**Deferred Mac-side (post-TestFlight):** (`@capacitor/keyboard` MOVED UP — it is step 2 of the
submission Mac day above, since that build happens anyway.) Live Activity rest timer, home-screen widgets,
**Apple Watch app** (log sets from the wrist — Mo confirmed "later", it's a full native target),
**video posting** (needs a native picker/recorder plugin — do it the Hevy way: 1 short clip per
workout, thumbnail + tap-to-play, ~30-60s cap, so bandwidth stays sane),
share-to-Instagram-Stories plugin, converting the top bar to a true scroll-under glass
overlay (marked TODO(device-test) in App.jsx), iOS 18 light/dark icon variants (light art exists at `assets/AppIcon-1024-light.png`,
decision was to stay single dark icon).

**Mo: PC-side prerequisites (do BEFORE Mac day so nothing blocks Mo once he's on the Mac)**
1. ~~APNs key~~ — DONE in a prior session. The `.p8` file is on the Mac; setting the
   `APNS_PRIVATE_KEY` secret from it is Step 0a of Mac day above. All other APNS_* secrets
   are already set. (Claude can't set secrets — no tool for it, and pasting the key into
   chat would expose it.)
2. ~~App Store Connect~~ — DONE (July 4). App record "Seshd — Gym Log & Lift Tracker",
   bundle id `com.seshd.app` verified, category Health & Fitness + Social Networking,
   age rating 4+, privacy questionnaire published with 8 data types, App ID capabilities
   ticked (Push, HealthKit, Associated Domains, Sign in with Apple, App Groups,
   Communication Notifications), `ITSAppUsesNonExemptEncryption=false` in Info.plist.
   ~~Screenshots/description~~ — DONE (July 11): listing copy entered, screenshots uploaded,
   Support URL set, App Review notes + demo account ready in `appstore-submission.md`.
3. ~~Resend SMTP~~ — DONE (July 4): domain `getseshd.app` verified, sender
   `hello@getseshd.app`, Supabase custom SMTP active (email rate limit 30/h).
   Still Mo-side later: "Confirm email" toggle at public launch; (DMARC is DONE — see above); Apple Services ID if Google/Apple sign-in ships at launch.

## The containment pass (started Aug 28, 2026) — MEASURE FIRST, the tool is `build/containment_audit.mjs`
The design critique's last open item ("less containment / fewer rounded cards" + a typography
pass), unparked by Mo on Aug 28. **Do not start from an impression of the app — measure.** My own
read from memory was wrong in BOTH directions last time (I said "everything is the same large
radius"; measuring found 26 distinct radii, i.e. arbitrariness, plus LOW containment on the screens
I had called over-contained). `containment_audit.mjs` walks 16 real screens and counts every
element with a corner radius AND a boundary the eye can see (a background differing from what is
behind it, a real border, or a shadow), classified by size and — the part a flat count cannot see —
**nesting depth**, since a card inside a card inside a card is what reads as assembled-from-a-kit.
It inventories typography on the same walk. It is a PROBE: it asserts nothing, so it is named
`*_audit.mjs` to stay out of `run_sims.mjs` (which globs `sim_*`/`pw_*`) per the
"a script that cannot fail does not belong in the battery" rule.
**It caught two defects in ITSELF before any number was trusted, both inherited from
`accent_audit.mjs`:** `page.mouse.wheel` is a NO-OP in this app (body is pinned `overflow:hidden`
for the app's whole lifetime, so scrolling happens in inner containers) — five "scrolled" screens
came back byte-identical to their unscrolled twins, and only the tour's own is-this-screen-distinct
check exposed it; and it looked for the Body Battery sheet on the TRACKER tab when it lives on your
own PROFILE, which is the exact failure CLAUDE.md already documents. `scrollBy()` now drives the
tallest genuinely-scrollable element directly and REPORTS when nothing moved. **accent_audit.mjs
still has both bugs** — its Body Battery shot is guarded by an `if` so it silently skips, and its
scroll shots are duplicates; fix them if that tour is ever re-run for a lime re-measure.
**★ AND ITS THIRD SELF-INFLICTED BUG IS THE ONE THAT MATTERED: AN OVERLAY DOES NOT REMOVE THE DOM
BENEATH IT, AND THE FIRST RANKING WAS PARTLY MEASURING STACKED DOM.** `exercise_detail` reported
**44 containers**, of which SIXTEEN were the Exercises tab's category chips (All/Chest/Back/…)
sitting underneath the overlay, plus the nav bar and the streak badge. Settings and the Body
Battery sheet are overlays over the profile and were inflated the same way. Scoped to the topmost
overlay now (highest-z fixed/absolute element over 240px tall — the height floor is what keeps the
50px nav bar from being mistaken for an overlay), and every line reports `[page]` or
`[overlay z=…]` so a wrong root is visible rather than silently shaping the numbers. **Total went
366 → 264: 28% of the original count was never on screen.** The lesson is the documented one hit
from a new direction — and note it inverted two conclusions, not just the totals: exercise_detail
is actually one of the LEAST contained screens (9 containers, 2 cards) and the Body Battery sheet
has 2 cards, not 7. Both had been on the "worst screens" list.
**Corrected baseline (Aug 28, dark theme, 428×926):** 264 containers over 16 screens. Worst first
— **tracker_home 7 cards/depth 1 (the landing screen, and now unambiguously #1)**, settings 6/3,
history_scrolled 6/1, profile_scrolled 4/2. 14 distinct rendered radii (20px dominant at 87 uses,
then 8/47, 14/46, 10/42). Typography: 19 distinct rendered sizes, 59 size/weight/spacing/transform
combos, 3 families.
**Finding 1, FIXED: `DAY_CARD_COLORS` was a SURVIVING TWIN of the deleted `DAY_COLORS` rainbow.**
Same positional indexing (`di % 7`), on the LANDING screen rather than the buried one the rainbow
was removed from — the "delete every call site of the old mechanism" rule, applied to a palette
instead of an event handler, and nobody grepped for a sibling. It was also broken as an identifier:
entries 1/5 and 2/6 were byte-identical, so a 6-day program showed two separate PAIRS of days in
the same colour (the original's flaw was one collision; this had two). It painted a 4px rail plus a
tinted number tile, making colour the FOURTH encoding of "which day is this" after the name, the
number and the row order. Rail is now the card's own hairline, tile is neutral.
**Finding 2, FIXED: a BOOLEAN IS A SWITCH, NOT A TWO-SEGMENT "On | Off" PICKER.** The container
count sent me to Settings (11 cards, depth 3) and LOOKING at it changed the diagnosis — worth
recording, because the metric was right about the screen and wrong about the cause. Its grouped
inset section cards are what iOS Settings actually looks like; flattening them to hairline
dividers would make the screen LESS native, not more. **Do not "reduce containment" on a settings
screen.** The real defect was the CONTROLS: five booleans (public profile + four notification
prefs) rendered as segmented On/Off pairs, which is the wrong control for the job — a segmented
control chooses among alternatives you can name, and "Off" is not an alternative, it is the
absence of the thing. Four identical pills also made the heaviest elements on the screen four
controls all sitting in their default state. New `Switch` component, deliberately reusing the
EXACT tokens the segmented control already used (`C.primary` filled / `C.divider` empty) — a
geometry change, not a repaint, so volt stays reserved. The genuine multi-choice rows (Light/Dark,
LBS/KG, weekly target 2-5) correctly stayed segmented.
**★ AND THE KNOB IS THE LESSON: ONE FIXED RIM ALPHA CANNOT SERVE BOTH THEMES.** The light knob is
white on a pale OFF track — measured **1.18:1**, and the knob's POSITION is what identifies the
state. The obvious fix is a rim (the PLATE_RING answer), but measuring the alphas showed the value
that clears light (0.5 → 3.37:1) drops the DARK knob from 4.64:1 to 1.63:1: the fix for one theme
is the bug in the other. The rim is theme-gated now (none on dark, 0.5 on light). Same family as
the share modal's muted-text alphas that were copied from the dark card and failed AA the moment
the surface flipped — **re-measure every hardcoded alpha on BOTH themes, and never assume one
value works for both.** Sim: `pw_switch` (both themes: five switches exist, no leftover On/Off
buttons, all labelled, the seeded OFF pref renders off, the knob edge clears 3:1, on/off tracks
differ by 3:1, and toggling both flips aria-checked AND writes to the server — a local-only
setState would be the dominant bug class in this app). Red-proofed by restoring the single fixed
rim: dark stays green, light fails at exactly 1.18:1.
**Finding 3, FIXED: chart axis labels rendered at 7px / 8.5px / 9px — and the GUARD had a third
coverage hole.** The app retired every 8px and 9px literal across 62 sites for sitting under the
11px floor, but `sim_designscale` swept `fontSize:` in STYLE OBJECTS only, so every SVG
`fontSize="7"` ATTRIBUTE was invisible to it: History's rotated month ticks (7px), the shared
progress chart's y-axis (8.5px mono) and its two date labels (9px) all survived the retirement
with the check green throughout. Same disease as the `sim_undef` engine-split gap and the
`src/lazy` blindness — third instance — so the rule is now explicit: **a property can appear as a
style key AND as an SVG attribute, and a guard that sweeps one is not sweeping the other.** All
bumped to 10 (UP, never down, same direction as the original 62). `sim_designscale` grew two SVG
sweeps and **immediately found two more sites nobody had spotted** — `TrendSparkline`'s hi/lo
labels at 8px — which is the guard paying for itself on its first run. Deliberately NOT swept:
the hand-built SVG STRINGS (`font-size="68"`, the Wrapped story card and the exercise share
image), because those draw into a 1080x1920 canvas where the px floor is meaningless.
**Measured, not assumed, because bumping an axis can crowd it:** the weekly chart's before/after
crops are byte-identical in size (428x119) with 8 bars and no collision — my own "~20 rotated
labels, might crowd" worry was simply wrong, and looking settled it in one screenshot. The
sparkline was the one real risk (a 38px-tall box); measured after the bump, its labels overflow
their svg by 1px into the card's own 10px padding, and the crop shows nothing clipped.
**Finding 4, FIXED: the Body Battery sheet had SIX LIME NUMBERS AND TWO RED ONES, and both halves
were wrong.** Its eight stat tiles coloured by sign alone — `startsWith("−") ? C.red : C.accent` —
so morning charge, deep sleep, resting HR, HRV, steps and active energy all came out volt. Volt is
reserved for PRs, progress, the muscle map and the streak; a resting pulse and a step count are
READOUTS, not progress. And with six of eight tiles lime the colour discriminated nothing, which is
the same "palette that encodes nothing" problem that retired the day rainbow, reached from a third
direction. The red was the worse half: it sat directly above the words "Normal energy use through
the day", so the colour contradicted its own caption and reported an ordinary day as an alarm.
All tile values are `C.text` now — the −/+ glyph in tabular mono already states the direction
without spending colour on it — so **the sheet has exactly one coloured number, the score it exists
to explain** (the headline keeps `fill`, which is real: it encodes the level band accent/gold/red).
**Deliberately NOT flattened**, though this sheet ranked second on container count: each tile
groups three lines (kicker / value / caption) in a two-column grid, so the containers are doing
real work and removing them yields a wall of text. Second time the count pointed at a screen whose
containment was fine — see Settings above. *Reduce containment* is not a rule to apply mechanically;
LOOK at the screen the number sent you to.
**Finding 5, FIXED: the streak card said "THIS WEEK" twice, two lines apart.** In the
no-streak-yet branch the kicker is `THIS WEEK` and the caption was the literal `"this week"`, so
the card read **"THIS WEEK / 1/3 / this week"** — the value sandwiched between two copies of the
same phrase. Every number was correct and nothing in the battery can see a defect like this; it
exists only in the sentence the three lines form together, which is the same class as the
Recovery-vs-fatigue contradiction and is why the house rule is to **read a card's lines ALOUD in
sequence after any copy or layout change**. The caption now names what the numbers ARE
("workouts"); the streak branch was already correct ("WEEKLY STREAK / 11 / wks · 3/3") and is
untouched. Found by LOOKING at the screen the container count had pointed to — the count was about
containment, the actual defect was copy.
**And the tracker's containment was deliberately left alone.** It ranks #1 (7 cards) and the three
program-day cards are the repeated-maximal-card shape the Day Preview flattening removed — but each
one carries THREE actions (tap-to-preview, Edit, Start), and a card is a reasonable container for a
multi-action object. That is the third screen in a row where the count pointed at containment doing
real work (see Settings and the Body Battery sheet). Mo also explicitly likes the Quick Start card's
lime glow border, so it stays.
**★ THE AUDIT OF THE SWITCH COMMIT FOUND THE FIELD THAT NEVER GOT THE SETTINGS-RACE GUARD.**
`notificationPrefs` was the ONE field with the optimistic-`setStore`-plus-immediate-`queueWrite`
shape and no protection: `loadUserData`'s `recent` branch (a 20s "an edit just happened" window)
covers exerciseNotes/workoutNotes/barTypes/closeFriends/weeklyTarget/isPublic, and the four
notification toggles never even stamped `_lastSettingsEditAt`. A foreground refresh landing before
the PATCH re-served the stale value and **the switch flipped back under the user's finger** — then
self-healed on a later load, which is precisely why nobody reported it. PRE-EXISTING (the old
segmented control had byte-identical behaviour); the switch commit was simply the moment it should
have been caught. Both halves fixed: the stamp on the notification path, and the field added to
the guard.
**★★ AND THE TIMING IS THE LESSON — TWO THROTTLES HAVE TO BE LINED UP OR THE TEST IS A NO-OP.**
The foreground refresh is throttled to once per 30s (`lastFetchRef`), so dispatching
`visibilitychange` a few seconds after boot does NOTHING. The first draft of the check did exactly
that, and **PASSED against the broken build** — the documented "a script that cannot fail" trap,
reached through a throttle rather than a bad selector. It must wait past 30s BEFORE the edit, which
is also the realistic shape of the bug (app open a while → change a setting → background). Note the
two windows barely overlap: the edit guard is 20s and the refresh throttle is 30s, so the race is
only reachable when the last fetch was already stale when you toggled. Red-proofed in BOTH
directions afterwards — red on the unguarded build (flips back to `true`), green with the fix.
Sim: `pw_switch`'s `[race]` section. **A second trap in the same session: restoring `src/App.jsx`
from a scratch copy does NOT rebuild `dist`, so the next probe run measured the OLD bundle** — the
red-proof result and the "fixed" result were swapped. Rebuild after every restore, or the two runs
you are comparing are not the two builds you think.
**Guard holes closed in the same pass.** The SVG sweeps added for the axis-label fix had six
constructible false negatives (`fontSize={ 7 }`, `fontSize = {7}`, `fontSize="7px"`,
`fontSize={"7"}`, `fontSize="9.25"`, and the hyphenated JSX form `font-size="7"`, which renders at
a real 7 CSS px). None existed in the tree, but a guard is worth what its worst case catches. One
tolerant regex now covers both attribute spellings, whitespace, braces, quotes and a `px` suffix,
and the template-string exemption is done by LOCATION (counting unescaped backticks) rather than by
hyphenation — which is what the first draft accidentally relied on while its comment claimed
otherwise. Red-proofed on all seven shapes, plus the complement: a `font-size="7"` injected INSIDE
a template-literal card stays GREEN, proving the exemption is real and not an accident.
`containment_audit`'s overlay picker also now requires `childElementCount > 0` — the `···` overflow
menus render a childless `position:fixed; inset:0; zIndex:50` click-catcher that cleared every
other filter, so opening one would have made it the root and reported a confident, wrong ~0.

## Device-feedback round (Mo testing, Aug 29 2026) — four reports, three were real bugs
- **★ "The silhouette for Strength and when you click exercises is not the same as the fixed one in
  Volume."** Correct, and worse than it looked: **18 muscles** in Strength mode were painted the
  EXACT body colour and vanished into the silhouette, plus every uninvolved muscle on the
  exercise-detail map. The zero-muscle fix had only ever reached the paths going through
  `_heatColor`; Strength's "no standard" branch and the detail map still returned `bodyCol`. The
  old comment defended that as "absence of data rather than a measured zero" — a true distinction
  the reader cannot see, whose only visible effect is the body losing its anatomy. One
  `emptyMuscleCol(C)` now serves all three. **Textbook one-fix-didn't-get-copied**, found by a user
  looking at two screens side by side, which is the class no automated check here can catch.
  `pw_musclezero` sweeps all three modes now (red-proof: 18 invisible muscles).
- **★ "Feels like it's counting too many shoulder exercises."** Real. **57 exercises** gave
  Shoulders half-credit as a secondary — **31 of them CHEST**, including pure isolation (Pec Deck,
  Cable Fly, DB Fly, pullovers), plus **11 SHRUGS**, whose primary is already Traps. Removed from
  isolation and shrugs, KEPT on presses (bench/incline/dips/close-grip) where the front delt
  genuinely works. Measured on a realistic push+pull week: **14.5 → 11.5** shoulder sets, and the
  remaining 3.5 is all pressing. Precedent: squat/deadlift were already excluded from Abs credit
  because bracing is not half a set — a fly is not half a set of shoulders either. **When a user
  says a number "feels" wrong, quantify it before agreeing OR disagreeing** — the count made the
  case in one query.
- **"On Volume, get rid of the # working sets this week."** Done. A whole-body set total mixes
  chest and calves into one figure no dose-response guidance applies to; the per-muscle counts are
  the tab's whole point. The "4+ grows · 10-20 maximizes" guidance stays — it explains the list.
- **Swipe-down-to-close on the Body Battery sheet.** Built into `<Sheet>` (opt-in via `dragHandle`)
  rather than that one caller, so all nineteen sheets can take it. Follows the house gesture
  pattern: ONE setState to drop the CSS transition, then direct writes to the ref'd nodes, outcome
  committed once on release. Two traps handled: the drag starts on the HANDLE, not the panel
  (these sheets scroll — a panel-wide drag would steal it), and the handle carries
  `touchAction:"none"` for the documented iOS reason. **The snap-back is animated by hand, not via
  state**: React's last committed transform is already `translateY(0)`, so a state reset would be
  an `Object.is` no-op and the directly-written offset would stay stuck. Sim: `pw_sheetdrag`
  (follows the finger, short drag snaps back, long drag closes, and the panel is at rest — not
  stuck at the drag offset — when reopened).
- **★ "Should we get rid of custom exercises in settings?" — KEPT, and looking at it found two real
  defects.** The section is ALREADY conditional (`customExercises.length > 0 &&`), so it does not
  render at all for anyone who has never made one — it is not clutter, and removing it would leave
  a typo'd custom exercise unfixable. But **Remove and "Clear all custom exercises" both fired on a
  single tap with no confirmation**, against the house rule that destructive controls go through
  `confirmAction`. Worse, the consequence is invisible and permanent-ish: **a custom exercise is
  what makes its name resolve to a muscle**, so deleting it silently strips the muscle mapping from
  every past workout that used it. Measured on the engine: a 4-set session went from
  `{Back: 4}` to `{}` in `weeklyMuscleVolume` the moment the registry lost the name, while
  `totalSets` still counted 4 — the sets stay in History with their volume and vanish from the
  muscle map, muscle readiness and "most trained". That is the documented library-invisible-name
  failure, reachable from a Settings button. Both now confirm, and the message COUNTS the real
  logged workouts at stake rather than saying "are you sure". Sim: `pw_customex` (red-proof: 5
  failures on the one-tap version, including proof it wrote to the server before confirming).
  **Verification note worth keeping:** the first attempt to prove the history damage used
  "Hammer Row Machine" and showed no change — that name collides with a library entry, so it
  resolved anyway. A genuinely unmatchable name was needed to see it. Pick a fixture name that
  cannot collide when testing name RESOLUTION.

## ★★ The Fable-5 audit: SEVEN findings, and the two worst were both caused by fixes made hours earlier (Aug 30)
A cold-context Fable 5 audit of the four unaudited commits. The pattern: **a fix that changes the
render tree or the store creates new bugs somewhere neither the fix nor its test was looking.**
- **★★ THE CHAT OPENED UNDERNEATH THE PROFILE, AND SILENTLY ATE UNREAD DMs.** My own regression
  from the chat-overlay change. The chat went in at zIndex 55; the profile overlay is portaled to
  `document.body` at 60, and `onMessage` only does `setChatPeerId(uid)` — nothing clears
  `profileUserId`. So tapping **Message** on a profile did nothing visible while ChatView mounted
  BENEATH it, started its 3s poll and PATCHed `read_at` on every incoming message: unread DMs
  consumed without ever being seen, and backing out of the profile dropped you into a conversation
  you never opened. A "dm" push tapped over a profile did the same. The old early return hid it by
  preempting the profile entirely. **Order is now nav 50 < profile 60 < chat 65 < post 70** —
  verified that nothing in ChatView opens a profile, so no path needs the reverse.
- **★★ `loadUserData` WIPES `store.posts` TO `[]` BEFORE CALLING `loadFeed`, WHICH MADE MY FIRST
  FIX COMPLETELY INERT.** The merge that lets `handleKudos`/`handleComment` find a post opened from
  a shared link is undone by the next foreground refresh: `loadFeed` carries only posts under 2
  minutes old and a shared post never is. The overlay kept rendering from its snapshot, so it
  LOOKED fine while every action on it went silently dead — the exact bug the merge was added to
  fix, back 30 seconds later. **I patched `loadFeed`'s carry filter first and the check still went
  red**, because by the time that filter runs `prev.posts` is already `[]`. Both sites now preserve
  the open post. **When a fix does not take, find the code that runs BEFORE it, not a better
  version of it.**
- **An RLS refusal is an empty 200, not a throw**, so the `"error"` state and its Try-again never
  covered the case its own comment described: open a `/p/` link signed out, get `[]`, sign in, and
  you stay latched on "the person who posted it keeps their account private" with the URL already
  consumed by `replaceState`. The `false` branch has a Try again now too.
- **The story ring had no follow filter.** `recentStoryPosts` gates on type and 24h only; what kept
  strangers out was incidental — they were absent from `store.users`. Merging a shared post's
  author in made a public stranger's story ring appear in your feed. Pre-existing hole, new path
  into it; now gated on `following`, the same rule `feedPosts` uses.
- **`SharedPostLink` dropped the whole LINE containing the URL**, so prose typed on the same line
  as a pasted link still vanished — the same defect the previous commit "fixed", surviving in a
  different shape. It strips the URL token now.
- **FIXED (Mo asked about it): MessagesScreen's 10s/300-row poll ran for the whole time a chat was
  open.** The list used to UNMOUNT when a chat opened (the chat was an early return); as an overlay
  it stays mounted underneath, so its poll ran alongside ChatView's own 3s one — ~6 extra fetches a
  minute of a screen nobody can see. Not a correctness bug, which is exactly why it is worth
  naming: it was a side effect of the overlay conversion rather than a decision. `paused={!!chatPeerId}`
  gates the interval and `load()` fires on resume so the list is never stale coming back into view.
  **When a screen stops unmounting, audit its timers** — every interval it owns just became
  permanent.
- **Probe lessons, four in one sitting:** section 9 failed because the fixture deliberately omits
  the author from `store.users`, so the feed card renders "?" and there was no name to tap — reach
  the profile through the post overlay, which is what resolves them. Section 10 reported "no kudos
  write" when the click was actually an UN-kudos (a DELETE), because `historyInteractions` persists
  across a reload and the stub only counted POSTs — count writes in both directions. Sections that
  ran on state left over from earlier sections measured whatever they landed on; both now start
  from a fresh `page.goto`. And `POST2` was seeded "just now", inside the 2-minute carry window,
  which would have made the eviction check pass for the wrong reason — it is 10 minutes old on
  purpose. **Every one of those made a real bug look like a passing test.**
- **Clean and worth not re-litigating**: `9cd33a8` is defect-free; `fb4ef53`'s chip is sound on both
  themes; no free identifiers or unpassed props; the chat overlay carries `data-no-tab-swipe` and
  both the tab swipe and PullToRefresh honour it; ChatView has no `position:fixed` children so
  EdgeSwipeBack's containing block is harmless; every sheet portals to body at z >= 300 so nothing
  became unreachable above the chat; the merged post is not persisted (`saveStore` strips `posts`)
  and the feed, profile counts, activity badge and pagination offset are all insulated from it.

## Sweep #5 (Aug 30, 2026) — the error rate is effectively ZERO, and the demo corpus had drifted again
**Postgres errors: 9 in 24h, and all nine are MINE** — every one is a `POST /mcp` audit probe,
role-sim or rolled-back test from the previous day's work. Zero user-generated errors. The
`personal_records` 23505 story that opened at 1,650/day (→953→83→58) is closed for good.
Auth logs clean: 52 `/token` calls, all 200, no failed-login or reset-email failures.
`client_errors` silent for 14 days. `code_redeem_failures` sitting at 0 rows, so the opportunistic
cleanup is working. Table sizes all proportionate to 8 profiles; nothing growing anomalously.
Orphaned `member_ids`: **0**.
**★ THE DEMO CORPUS HAD DRIFTED AGAIN, AND THE MAXIMUM SAFE SHIFT WAS SMALLER THAN IT LOOKED.**
Newest persona post was 3-5 days old and each persona had only **2** workouts inside the 7-day
muscle-map window — three days from an empty "Muscles Trained" on every persona. The newest
persona row across all shifted tables was a KUDOS at `08-27 22:55Z`, not a post, so `+3 days`
would have future-dated it and **+2 was the ceiling** — pick the offset from `max()` across every
table you intend to shift, not from the one you happen to look at. After: newest persona post
1-3 days old, every persona 3+ workouts in window, `seshdreview` 6. Backup:
`demo_shift_backup_20260830` (244 rows).
**★ AND THE VERIFICATION CAUGHT A NEW INSTANCE OF THE ORDERING TRAP, IN THE MIRROR DIRECTION.**
The documented version is "a persona kudos on a RECENT REAL post goes FUTURE under the shift".
This time it was the opposite: **Mo's OWN kudos on persona posts**. The post moved +2 days, his
real kudos correctly did not, so five kudos ended up dated BEFORE the post they sit on. Fixed by
the same rule — placement inside `[post.created_at, now())`, implemented as
`post.created_at + least(3h, (now() - post.created_at)/2)` so it is strictly after the post and
strictly before now by construction. Backup: `demo_shift_kudosfix_20260830`.
**The generalisation: shifting one side of a relationship breaks its ordering with the side you
correctly did not shift.** Verify DATABASE-WIDE, not persona-scoped — a persona-scoped check
would have reported clean here, because both offending rows' owners were real users.
**★ FIVE TRIGGER FUNCTIONS WERE CALLABLE AS RPCs AND SEVEN WERE NOT — the one-guard-didn't-get-
copied class, in the database.** `enforce_group_creator_manages`, `enforce_group_post_author_edit`,
`enforce_message_content_immutable`, `touch_personal_record_updated_at` and
`transfer_groups_on_profile_delete` all had EXECUTE; the other seven had it revoked.
**NOT exploitable — measured, not assumed**: Postgres refuses with "trigger functions can only be
called as triggers". Revoked anyway as defence in depth, which cleared the advisor warning.
**Two things worth keeping from doing it:** `REVOKE … FROM anon, authenticated` CHANGED NOTHING
(the grant is to `PUBLIC`, which is why the other seven read false) — the statement succeeded and
had no effect, so check the privilege afterward rather than trusting the revoke. And trigger
FIRING does not consult EXECUTE: verified after the revoke by driving two forbidden group edits
(both still refused) and a no-op PR update (date still preserved). **The first version of that
probe reported "guard did not fire" and was wrong** — it set `member_ids` to a value that removes
exactly the caller, which the guard deliberately ALLOWS. Read what the guard permits before
concluding it is broken.
**Still open, unchanged:** leaked-password protection (paid plan), `pg_net` in public, and the two
duplicate `workout_codes` DELETE policies (documented as harmless, consolidate when that table is
next touched — deliberately not touched here). The four SECURITY DEFINER warnings that remain
(`profile_is_public`, both redeem RPCs, `group_image_member_check`) are all deliberate.

## ★★★ A PADDING VALUE ATE THE SHARE CARD, AND I SPENT FOUR ROUNDS CALLING IT A WEBKIT BUG (Sep 3)
Mo, over several days: "found a bug" (a screenshot of the finish sheet), then "still the same", then
finally the sentence that cracked it — **"It's all squished, look how much space there is at the
bottom, it didn't use to be like that."** Two symptoms, one cause, and the cause was one number.
**`0fbc993` (Aug 24) raised the finish sheet's footer padding from 32px to 160px** so the "Workout
saved" toast (`ToastHost`, fixed at `bottom:90`, painting over the z=300 sheet) would stop covering
"Don't share" / "Undo finish & edit". The panel is `max-height:90dvh` with a **static footer** and a
**`flex:1` scroller**, so every pixel the footer reserves comes straight out of the scroller. The
extra 128px moved the scroll fold from BELOW the share card to THROUGH its stats row — "TIME/SETS
labels render, values cut" — and left a visible band of empty sheet under the last button.
**★ IT WAS NEVER AN iOS BUG, AND THE WAY I CONVINCED MYSELF IT WAS IS THE LESSON.** I compared a
**DOM height in Chromium** (`getBoundingClientRect` → 519) against **screenshot INK on the device**
(→ 337) and concluded WebKit was collapsing the card. Measured the SAME way in both, Chromium
showed **283px of dead space against the device's 177** — my own machine had it WORSE the whole
time. Four rounds of fixes (removing `aspectRatio`, adding `flexShrink:0`, removing a
`marginBottom:auto`, shipping a device probe) were aimed at a layout collapse that does not exist.
**Measure the same QUANTITY in both engines before concluding "engine-specific".**
**★ AND THE PROBE WAS RIGHT WHILE I WAS WRONG.** `ShareCardGeometryProbe` reports only when the
card's own geometry is bad (`height <= 250 || scrollHeight > clientHeight+2`). It never fired,
because **the card was always healthy** — it is the space it is GIVEN that was wrong, one level up.
A silent instrument that disagrees with your theory is evidence about the theory. I read its silence
as "he hasn't got the bundle yet" twice before taking it seriously.
**The non-determinism was the other tell I missed**: three device screenshots gave three different
card heights (90, 148, 337). A real layout collapse is deterministic; a scroll FOLD moves with
whatever sits above it (the hype line, 0-4 "YOU BEAT LAST TIME" rows).
**The fix removes the reservation rather than tuning it**: footer back to
`calc(env(safe-area-inset-bottom) + 24px)`, and the redundant toast deleted —
`setShowWorkoutSummary(true)` fires unconditionally immediately BEFORE it, so "Workout saved"
always landed on top of a sheet already showing the saved workout. `"Workout posted"` survives:
sharing is an outcome the sheet does not state. Measured: scroller **444 -> 580**, visible card
**331 -> 467**, dead space **283 -> 147**.
**Guard: `pw_finishcard`** now asserts the footer's `padding-bottom` is < 60px and that the scroller
keeps > 65% of the panel (56% broken / 74% fixed — a threshold between the two, not pinned to
today's content). Red-proofed at 2 failures naming both numbers. **Nothing else in the battery could
ever have seen this**, because every assertion about the card itself passes on every version of the
bug — the defect is in the sheet's space allocation, so that is what the guard measures.
**Process note worth keeping: the cold-context agent earned its keep by CONTRADICTING me.** It was
given the full measured picture and came back "your hypothesis is wrong, and so is the iOS-only
premise", with a falsifiable prediction (pixel-scan Chromium the same way; expect dead space there
too). Running that prediction is what ended a four-round chase. Ask for the disproof, and then
actually run it.

## ★★★ THE FOCUS SHIM — `resize:"none"` IS BACK ON AND DEVICE-CONFIRMED (Sep 4)
**CONFIRMED ON DEVICE by Mo, bundle `2026-09-04a`: "Keyboard looks good and no background, I think
everything seems fine."** That is the verdict that counts for this whole class — the battery passed
on all three attempts, including the two that were badly wrong, so device confirmation is the only
thing that ever settled it.
**★ AND IT MAKES THE MAC-DAY KEYBOARD ITEM REDUNDANT.** The black box was iOS 26's translucent
keyboard sampling the bare `UIWindow` that the SHRINKING webview exposed. With `resize:"none"` the
webview never shrinks, so there is no vacated strip to sample and the box cannot occur —
`Keyboard.autoBackdropColor:"dom"` was the fix for the box while KEEPING the shrink, and there is
no longer a shrink to keep. It stays committed in `capacitor.config.json` as insurance (it costs
nothing and would matter again if `none` were ever reverted), but it is no longer a reason to do a
Mac day, and the top of the Mac-day list was rewritten accordingly.
Mo: "I'm ready for 2 whenever." Built with him on the phone rather than shipped blind, because
nothing in this repo has a software keyboard and that is exactly how the two earlier attempts got
through green.
**TWO mechanisms, and both are required — the earlier attempt shipped only the first:**
  * a field in a **FIXED overlay** -> `KB_SAFE_INSET` ends the overlay at the keyboard line.
  * a field in a **SCROLLER** -> the shim in `src/main.jsx` scrolls it clear on focus, AND pads
    that scroller by the keyboard height first, because without the pad max-scroll leaves the last
    row at the physical bottom and no amount of scrolling can expose it.
**★ THE SHIM MUST READ THE CSS VARIABLE, NOT A JS COPY OF IT.** The first cut kept the height in a
module `let` that only the native `keyboardWillShow` listener set — so the shim could not run
anywhere without a device, and `pw_kbinset` (which simulates the keyboard exactly as the plugin
does, by setting `--seshd-kb`) measured a mechanism that was inert BY CONSTRUCTION and reported 10
buried fields as if the app were broken. `_kbHeight()` reads the variable, so simulating the
keyboard drives the real code path. **Its `focusin` listener is registered UNCONDITIONALLY**, not
inside the `if (K)` Capacitor check: moving between fields with the keyboard already up fires no
`keyboardWillShow`, and keeping it outside is also what makes the shim reachable in a browser. It
is inert wherever `--seshd-kb` is unset, which is every web session.
**Guard: `pw_kbinset` FOCUSES each field before measuring it.** Measuring an unfocused field tests
the layout nobody types into — it would report a field that is fine in practice, or miss a shim
that silently does nothing. Focusing is what a finger does, so the assertion is the real question:
"after I tap this field, can I still see it?" The live-workout scene is the shim's red-proof
(10 buried with the shim disabled, 0 with it) and deliberately seeds TEN exercises, because a
two-exercise fixture fits above the keyboard and cannot see this bug at all.
**★ AND ONE SCENE IS VACUOUS FOR THE SHIM, WHICH IS WORTH SAYING RATHER THAN COUNTING IT.**
The Edit History scene PASSES with the shim disabled: that modal is a fixed overlay, so
`KB_SAFE_INSET` already ends it at the keyboard line and its inner scroller fits above. It is a
real check of the inset and NOT of the shim. The audit's 13 buried fields there were measured when
that modal was still unconverted.
**Fixture traps hit while writing it, both already in this file:** the live workout's marker was
"Push Day", which is the workout NAME and now lives in an `<input>` — `innerText` never contains it,
so the scene could not confirm arrival (use "Discard"). And the live-workout seed persists for the
page, so a resumed workout hid History and the Edit History scene could never arrive; init scripts
run in order, so a later one clearing `seshd_active_session` wins.
**Still not covered and worth knowing:** `env(safe-area-inset-bottom)` stays ~34pt under `none`
while the keyboard covers the home indicator, so every `calc(env(safe-area-inset-bottom) + N)`
bottom pad leaves a ~34px dead band above the keys. Cosmetic; measure it on device before chasing.
**★★ AND THE SUITE'S OWN FLAKE WAS ITS FIXED SETTLE, NOT THE SHIM — THE APP WAS RIGHT ALL ALONG
(Sep 5).** `pw_kbinset` failed about ONE RUN IN FIVE, always by a hair: `bottom=538` and
`bottom=539` against a LINE of **538**. A one-pixel miss is not a scroll that failed, and that is
the tell worth reading sooner than it was. `buried()` focused a field and waited a FIXED
`rAF, rAF, setTimeout(40)` (~72ms) before measuring — but **the shim's own `sc.scrollTop += over`
IS A SCROLL**, and the live workout's header is scroll-driven through a rate-limited rAF follower
that takes up to **MIN_TRAVEL_MS (340ms)** to arrive. That header is a flex sibling ABOVE the
scroller, so while it travels the scroller's `clientHeight` is still changing and everything inside
it is still sliding. Measured: the scroller walked **708 -> 831** across the first six fields, and a
field's bottom moved as much as **114px AFTER** the old sample. The guard was reading a number
mid-flight; whether it landed on 537 or 539 was luck.
**The settled position is 524 on every field, every run** (4 runs x 21 fields, each re-measured
600ms later, `max_late` exactly 524) — comfortably clear of the line. **So there was never an app
bug here**, which is also why the earlier clamping hypothesis was disproven and why measuring ONE
field in isolation showed a healthy 511-515: in isolation the header is not animating. The
sequence, not the field, was the variable.
**Fix: poll for a resting layout instead of guessing a duration.** Two frames first — the shim
lifts on the frame after `focusin`, so concluding "stable" before it runs would measure the
UNLIFTED field — then wait for four consecutive frames that move the field less than 0.5px, capped
at 90. Verified to agree with the fully-settled 600ms reading on **21/21 fields across three runs**;
the worst field needs 33 frames and most exit in four, so it is no slower in practice. **A layout
that never comes to rest is reported as its own finding** rather than a verdict read off a moving
target. Red-proofed with the shim disabled: **10 buried fields named, every control check green**,
so the settle loop did not neuter the check. 10 consecutive green runs after, against ~1-in-5 red
before.
**★ THE GENERAL RULE: A FIXED `setTimeout` AFTER AN INTERACTION IS A GUESS ABOUT AN ANIMATION YOU
DO NOT OWN, AND THIS APP HAS SEVERAL THAT OUTLAST THE USUAL GUESS** — the workout header's follower
at 340ms, `SHEET_MS`, the rest-timer bar. Poll for stability. And the corollary that would have
saved a session here: **when a guard fails by ONE PIXEL, suspect the measurement's TIMING before
the mechanism it is measuring.**

## ★★★ `resize:"none"` WAS OFF FOR A DAY — THE PLUGIN'S SOURCE IS WHY (Sep 3)
A cold-context audit of the finished work found the premise underneath BOTH attempts was wrong, and
the evidence is mechanical rather than a judgement call. **`@capacitor/keyboard`'s `Keyboard.m:195-199`
unconditionally does `removeObserver:self.webView` for UIKeyboardWillShow / WillHide /
WillChangeFrame / DidChangeFrame** — the webview is never told a keyboard exists. Under `native`
that does not matter, because the plugin SHRINKS the frame, so a low field falls outside the
shortened scroller and inner scroll-into-view lifts it. Under `none` the layout viewport still runs
behind the keyboard, the field is already "in view", and **nothing scrolls it — scrollable ancestor
or not.** The entry below records "WebKit's focus-scroll can only rescue a field that has a
SCROLLABLE ancestor" as measured fact. It was inference, it was wrong, and it was load-bearing:
`pw_kbinset` EXEMPTED every input with a scrollable ancestor on the strength of it.
**What that exemption was hiding, measured:** a live workout with 11 exercises has **TWENTY** inputs
below the keyboard line (every "Add note..." and per-exercise rename field from the third exercise
down), and **EditHistoryModal has 13** — none of them in a fixed overlay, so `KB_SAFE_INSET` cannot
reach any of them. That is the app's core flow, and far worse than the black box `none` was meant
to cure. So `none` is off, and re-enabling it needs a **focus shim** first: on focus, scroll the
field's own scroller until it clears the keyboard, and pad that scroller so the last item can still
get there. New subsystem, unverifiable in this repo (no WebKit engine, no software keyboard) —
build it with a device in hand.
**EVERYTHING ELSE STAYS AND IS INERT BY CONSTRUCTION**, which is the useful shape to copy: every
consumer reads `var(--seshd-kb, 0px)`, so while `src/main.jsx` never PUBLISHES the variable they all
resolve to 0 and behave exactly as before. **The pairing invariant is therefore about PUBLISHING,
not consuming** — `native` (webview shrinks) plus a published height (consumers inset too) lifts
everything twice. `pw_kbinset` polices the publisher.
**★ THE GUARD'S STRUCTURAL HALF WAS REWRITTEN THREE TIMES AND WAS WRONG EVERY TIME, SO IT WAS
REPLACED BY SOMETHING IT CAN DECIDE.** Asking "does this backdrop's subtree contain an input" by
walking JSX failed as an indentation walk (stopped at the element's own header — EditHistoryModal's
13 fields were never read, and it shipped unconverted while the check printed PASS), failed as a
brace walk (a split style object means the match lands INSIDE `style={{ … }}`, so the walk hits its
closing braces immediately), and when widened to catch `Sheet` — whose input arrives via
`{children}`, making the ONE site that covers every sheet in the app invisible — it over-reported
five innocent backdrops. **A parse wrong in both directions is worse than no parse: it hides real
gaps behind noise.** It now asserts a per-file FLOOR of `KB_SAFE_INSET` occurrences, which fails on
the regression that matters (a revert) and stays quiet on a legitimate addition. Red-proofed on all
three cases that previously slipped through.
**★ AND EVERY "SCENE REACHED" MARKER WAS SATISFIED BEFORE THE THING UNDER TEST EXISTED.**
"Send feedback" is the Settings ROW, "Edit profile" the profile BUTTON, "Search exercises" the
workout's ghost button — all rendered before the sheet/modal/picker opens. A scene whose second tap
missed still found its marker, reported zero inputs and PASSED. The precondition is now a VISIBLE
INPUT, which is the observable proof the container actually opened.
**★ AND A SECOND AUDIT FOUND THE BUG INSIDE MY OWN FIX: TWO `transition:` KEYS IN ONE OBJECT
LITERAL.** `Sheet`'s backdrop declared `transition: bottom …` and, two lines later in the SAME
literal, `transition: opacity …`. The later key silently wins, so the bottom transition was dead
from the moment it was written — every sheet would have SNAPPED 336px to the keyboard line while
the keyboard glided in behind it, which is exactly the jump its own comment claimed to remove.
A duplicate key in an object literal is not a syntax error, and nothing in this toolchain reports
one; the tell was that the computed `transitionProperty` on the live backdrop read `opacity`.
Merged into one declaration listing both properties. **Grep a style object for a repeated key
whenever you add a property to one you did not write.**
**★ AND THE `min()` CAP WAS NOT THE EQUIVALENCE IT CLAIMED.** `maxHeight: min(<caller>, 100%)`
resolves `100%` against the SHORTENED backdrop, so a sheet asking for `85dvh` clamps to the whole
keyboard-line height and its top edge lands at y=0 — the drag handle and the Settings "Done" row
under the clock. Under `native` the same sheets topped out around y=81 on a notched phone, because
the shrunken viewport still began below the safe-area inset. The cap subtracts
`env(safe-area-inset-top)` now. Measured cases: Settings (`85vh`) and the exercise picker
(`calc(100dvh - env(top) - 40px)`) both landed at -1..538 before the fix.
**What the focus-shim work must ALSO handle, all measured by that audit:** the hand-built modals
got no cap at all, so Edit Profile sits at 3..536 and any content growth (a validation line, Dynamic
Type) overflows an `alignItems:center` backdrop and clips the TOP, taking Cancel/Save with it —
same latent shape in GroupDetail's picker and NewPostModal; and an unconverted SCROLLER whose bottom
edge is the physical bottom has a max-scroll that leaves its last row at y=874, so its final ~336px
of content is unreachable by any amount of scrolling (EditHistoryModal's last input measured 842 vs
a 538 line; ProgramDetailView's last note 646 vs 310 under native — exactly 336 apart).
**Corrections to the entry below, from the same audit:** `keyboardAnimationDuration` DOES NOT EXIST
— `Keyboard.m:259-262` sends `{keyboardHeight}` only and `keyboardWillHide` sends `nil` — so any
claim that a transition "follows the keyboard's own reported duration" is false; it is always the
250ms fallback. There are **18** `<Sheet` call sites, not 19. And under `none`,
`env(safe-area-inset-bottom)` stays ~34pt while the keyboard covers the home indicator, so every
`calc(env(safe-area-inset-bottom) + N)` bottom pad leaves a ~34px dead band — another thing the
focus shim work has to account for.

## ★★★ THE INSTAGRAM KEYBOARD PATTERN, DONE PROPERLY — AND IT NEEDS NO MAC (Sep 3)
**(Superseded by the entry above: the pattern really is OTA-able, but it needs a focus shim this
does not have, so `resize:"none"` is off. Kept for the measurements and the KB_SAFE_INSET design.)**
**Mo's correction, and he was right: "I thought that we didn't need the Mac to do what Instagram
does with keyboard."** The pattern — tell iOS not to shrink the webview, publish the keyboard's
height, let the UI ride up with it — is **entirely OTA-able**: `setResizeMode` is a JS-callable
plugin method, the listeners are JS, the layout is CSS in the bundle. The ONLY Mac-side item is the
*fallback* `Keyboard.autoBackdropColor:"dom"`, which kills the black box while KEEPING the old
shrink behaviour. The first attempt was reverted below because it was INCOMPLETE, not because it
needed native work, and the revert note wrongly pointed at a Mac day. Finished OTA the same day.
**`KB_SAFE_INSET` is the whole fix, and it is one constant**: `{ top:0, left:0, right:0,
bottom:"var(--seshd-kb, 0px)" }`, used INSTEAD of `inset:0` on every full-screen fixed backdrop
that contains a text input (12 sites: `Sheet`'s own backdrop, which covers all 19 sheets at once,
plus 8 hand-built modals in App.jsx and 3 in `src/lazy/`). **It is not a new layout** — under the
old `resize:"native"` those backdrops were already living in the shrunken 402x538 viewport with the
same centring, so ending at the keyboard line reproduces the geometry they have always shipped
with, in CSS, without the native re-layout jump that reads as lag. That equivalence is what makes
the change safe to apply mechanically; the trap it avoids is inventing a *new* geometry (my first
cut added `overflowY:auto` to a centred backdrop, which is the documented top-clipping combination).
One more thing `Sheet` needed and the hand-built modals did not: several callers ask for
`maxHeight:90dvh`, and **`dvh` does NOT shrink when the keyboard opens under `none`** — so a tall
sheet would overflow the shortened backdrop and, because it is `align-items:flex-end`, overflow
UPWARD and lose its header off the top. The panel's cap is `min(<caller's>, 100%)`, which changes
nothing while the keyboard is down.
**★ THE GUARD IS STRUCTURAL, BECAUSE DRIVING SCREENS CANNOT SCALE HERE.** The first sweep found 3
buried fields across 4 screens; a static scan then found **TEN more backdrops** in the same class
that no fixture reached. So `pw_kbinset` asserts the SHAPE — every fixed backdrop whose subtree
holds an `<input>`/`<textarea>` must use `KB_SAFE_INSET` — alongside the driven geometry checks.
Red-proofed by reverting one site: it names the exact `file:line`.
**★ AND THE GUARD COULD NOT SEE ITS OWN SUBJECT UNTIL IT RAISED THE KEYBOARD.** `--seshd-kb` is
published by the native plugin's `keyboardWillShow`, which does not exist in Chromium — so the
`var(--seshd-kb, 0px)` fallback won, every container kept full height, and the suite measured the
page as if no keyboard were open. It could never have gone green however correct the fix, and its
red meant nothing. It sets the variable itself now, exactly as the plugin does. *A guard for a
native-event-driven layout must simulate the event, or it is measuring the wrong document.*
**★ AND A BUILD THAT FAILS IS NOT A MEASUREMENT.** Two rounds were spent concluding "the Edit
Profile inset does not work" while `npm run build` had been failing the whole time and the guard
was driving a STALE `dist`. The cause was the documented JSX trap — `createPortal((` takes ONE
expression, so a `{/* comment */}` plus the element is two siblings and a syntax error — and it was
invisible because the build output was piped through `grep -E "error|built in"`, which printed a
line containing "errors" that read like normal output. **Check the build SUCCEEDED before believing
anything the guard says**, and confirm the change is in the bundle: `grep -o` and count, never
`grep -c`, which counts LINES and returns 1 for any minified chunk no matter how many hits.

## ★★★ `resize:"none"` BURIED THREE FIELDS, AND THE PREMISE THAT SHIPPED IT WAS WRONG (Sep 3)
**(Superseded by the entry above — the fields are fixed and `none` is back on. Kept because the
measurement is the reason the fix has the shape it does.)**
Caught by auditing my own unaudited commits, BEFORE the bundle was published — measured, not read.
`26da516` set `Keyboard.resize:"none"` so the WKWebView stops shrinking under the keyboard, and
reasoned that the only thing which then cannot get out of the way is something **PINNED to the
bottom**, "in this app that is the chat composer" — so the composer padded by `--seshd-kb` and
nothing else needed touching. **That premise is false**, and it is false for a reason worth keeping:
**WebKit's focus-scroll can only rescue a field that has a SCROLLABLE ancestor.** This app's
overlays are `position:fixed` boxes sized to the LAYOUT viewport, which `"none"` stops shrinking —
so their content re-flows DOWN into the keyboard's area with nothing to scroll. Same field, same
code, driven at 402x874 (`none`) against the 402x538 that `native` produces, keyboard 336:
```
  Settings -> Send feedback textarea   bottom 463 -> 799   (261px under, NO scrollable ancestor)
  Edit Profile -> bio textarea         bottom 464 -> 596
  Edit Profile -> age "e.g. 28"        bottom 541 -> 673
```
**The Edit Profile pair is the instructive half**: at 538 the modal's content OVERFLOWED, so it had
a scroller and WebKit could lift those fields; at 874 the content FITS, the scroller is gone, and
nothing can. *Making a container taller can REMOVE the very scrollbar that was rescuing its
content* — the opposite of the intuition that more room is safer. And the feedback field is a
`<Sheet>`, i.e. bottom-anchored: **every one of the eleven bottom sheets carrying a text input is
in this class**, not just the composer. That sweep covered 4 screens out of ~72 inputs, so treat
three as a LOWER BOUND.
**REVERTED FOR A FEW HOURS rather than patched, and the asymmetry was the argument at the time**
(it is now fixed properly instead — see above): `"none"`'s remaining benefit
is small (the black box's real fix is `Keyboard.autoBackdropColor:"dom"`, already committed and
waiting on a Mac `cap sync`; the layout drift was already handled by top-pinning), while its cost
is fields you cannot see while typing into them. The `--seshd-kb` listeners STAY — publishing the
height costs nothing and is what the eventual fix consumes — but **the composer's consumption was
reverted with it**: under `native` the webview shrinks AND a consumer would pad, lifting it twice.
Both or neither.
**Going back to `"none"` needs the CONTAINERS to end at the keyboard line** — a global
`height: calc(... - var(--seshd-kb, 0px))` on every full-screen fixed overlay and bottom sheet,
which reproduces `native`'s geometry in CSS without its native re-layout jump — plus a sweep of
EVERY input, not four screens.
**Guard: `pw_kbinset`, and it is CONDITIONAL ON THE SOURCE because neither branch is vacuous.**
With `"none"` present it drives the app at the full viewport and fails on any input whose bottom
falls below the keyboard line inside a fixed container with nothing to scroll; with `"none"` absent
it asserts NOTHING consumes `--seshd-kb` (the both-or-neither invariant). Red-proofed in both
directions: reinstating `"none"` names all three fields with the exact numbers above while the
exercise-picker control stays green, and reinstating the consumer names its file:line.
**★ AND THE GUARD'S OWN FIRST RUN CARRIED TWO OF THIS FILE'S DOCUMENTED PROBE BUGS.** Its
"did I reach this screen" marker was `"on your mind"` — which is a **placeholder ATTRIBUTE, never
`innerText`**, so that scene could never be confirmed reached. It failed LOUDLY ("verdict unknown")
instead of passing, which is the one design decision that saved it; a scene-reached check that
reports PASS when it did not arrive is worth less than nothing. And the red-proof that reinstated
the consumer **silently never ran**: its `count(...)==1` assert threw, because that exact `<div
style={{ flex:1, ... minHeight:0 }}>` line exists TWICE in `MessagesScreen.jsx` (line 126 is the
list, 294 is ChatView) — the same two-match trap that file has now sprung twice in one session.
Target by index when the text is not unique, and **read the assert's output: a red-proof that
throws is not a red-proof.**
**★ AND THE CHECK THAT ALMOST LET IT SHIP: "is this already on his phone?"** `grep -c setResizeMode`
over `dist/assets/*.js` returned 0 for the published zip — and 0 for the CONTROL too, because
`src/main.jsx` builds into the **entry chunk (`index-*.js`)**, not `App-*.js`. The conclusion
("not published, no rush") was right by luck off a grep that could not have found it anywhere.
Grep the WHOLE `dist/`, and always run the control first: *a zero from a search that cannot find
the thing is not evidence of absence.* (It genuinely was unpublished — `2026-09-03d` carries
neither `setResizeMode` nor `seshd-kb` — so nothing reached a device.)

## ★★ THE "BLACK BOX AROUND THE KEYBOARD" IS iOS 26 GLASS OVER A SHRUNKEN WEBVIEW (Sep 3)
Mo, twice: the keyboard "starts as light gray then after 1 sec it gets darker and has a black box
around it". I chased this as a THEME problem for two bundles and both fixes were aimed at the wrong
layer. A cold-context Fable agent found the real mechanism and it is native, not CSS.
**The keys never change — only what is BEHIND them.** iOS 26's Liquid Glass keyboard is translucent
and blurs whatever sits behind it. `@capacitor/keyboard` defaults to `resize: native`, and its
`onKeyboardWillShow` schedules `_updateFrame` at `animationDuration + 0.2s`, which then SHRINKS the
WKWebView instantly. `CAPBridgeViewController.loadView` sets `view = webView` — the controller has
no view of its own — so the strip the webview vacates is the bare `UIWindow`, which paints BLACK.
For the first ~0.45s the glass samples the cream page; after the shrink it samples black. Opaque key
caps are unaffected, which is exactly the reported "light keys, black box".
**MEASURED FRAME BY FRAME ON MO'S OWN RECORDING, and this is the falsifiable check to re-run:**
at 30fps, the page's content bottom held at 1881 through t=1.03s, then jumped to 1616 at t=1.07s —
the instant `_updateFrame` shrink — and the keyboard surround's luminance went 180 -> 157 **on that
same frame**. Not before it, not a frame after. If the surround ever darkens while the page layout
is untouched, this mechanism is wrong.
**The fix is CONFIG AND NEEDS A MAC** (`npx cap sync ios`): `"Keyboard": { "autoBackdropColor":
"dom" }` in `capacitor.config.json`. `"dom"` rather than a fixed colour because the plugin re-reads
`getComputedStyle(document.body).backgroundColor` on every `keyboardWillShow`, and the scroll-lock
effect already paints body from the active theme — so all nine themes and a live theme switch are
covered by construction. Shipped in @capacitor/keyboard 8.0.4 (ionic-team/capacitor-plugins #2403,
"On iOS 26 the new keyboard is transparent with rounded edges, which can render a black box
underneath"); the lockfile has had 8.0.5 since Aug 18, so the binary already contains the code with
the option off.
**★ TWO THINGS I WROTE IN THIS FILE AND IN THE SOURCE WERE FACTUALLY FALSE — corrected in place:**
* **WebKit does NOT derive the keyboard's appearance from CSS `color-scheme`.** Verified in WebKit
  source: `WKContentViewInteraction.mm` never sets `keyboardAppearance`, and
  `WKExtendedTextInputTraits` initialises it to Default and leaves it. So the `color-scheme` work in
  bundle `2026-09-03a` was correct for form controls and scrollbars and ALWAYS INERT for the
  keyboard. It could not have caused the flip and could not have cured it.
* **`Keyboard.resize:"none"` IS OTA-able** — `setResizeMode` is a JS-callable native method
  (`KeyboardPlugin.m:11`), contradicting the next-Mac-day note further down this file. Whether to
  flip it is a different question and the answer is still no without a device pass: `none` leaves
  bottom-anchored inputs (the chat composer) under the keyboard, and `body` leaves the 21 `100dvh`
  layouts — AuthScreen, the screen App Review rejected — taller than the shrunk body and clipped by
  `#root{overflow:hidden}`.
**`Keyboard.setStyle` (bundle `03b`) is neither the cause nor the fix, and it STAYS.** Keep it
theme-driven rather than `Default`: Default only matches when the OS appearance and the app theme
agree, and is wrong when they do not (dark keys on Summer, light keys on Midnight). One honest
unknown: on iOS >= 17.4 WebKit may hand UIKit a `WKExtendedTextInputTraits` that the plugin never
swizzles, so `setStyle` may be INERT on iOS 26. Cheap device tell — if the phone is in Dark Mode and
the keys are LIGHT on Summer, the swizzle works; if they are dark, it is inert.
**★ "THE KEYBOARD SNAPS DOWN INSTEAD OF FOLLOWING YOUR FINGER" IS STRICTLY NATIVE, AND EVEN THEN
PARTIAL HERE.** No JS/Capacitor API can read or drive the keyboard's frame in a WKWebView; `.blur()`
only triggers the full hide animation, so the app's swipe-dismiss is instantaneous by construction.
(The plugin adds to the snap: `onKeyboardWillHide` calls `setKeyboardHeight:0 delay:0.01`, restoring
the full frame while the keyboard is still sliding out.) The native primitive is one line —
`webView?.scrollView.keyboardDismissMode = .interactive` in a `CAPBridgeViewController` subclass —
**and it would do nothing as this app is built**: Capacitor sets `scrollView.bounces = false` and the
body is `position:fixed; overflow:hidden`, so the outer `WKScrollView` never pans. Every real scroll
is a DOM `overflow:auto` container, which WebKit backs with private `WKChildScrollView` instances
whose `keyboardDismissMode` is not exposed. Reaching those means swizzling a private WebKit class by
name in a local plugin — feasible, untested, and during the drag the `resize:native` frame stays
shrunk until WillHide, exposing the same window strip. Budget it as an EXPERIMENT on a Mac day, not
as a fix, and do `autoBackdropColor` first since it colours that strip anyway.

## ★★ `aspect-ratio` + `overflow:hidden` ATE THE PR LIST OFF THE "NEW PR!" CARD (Sep 2)
Mo, from a device screenshot of the finish sheet: "Found a bug." The share card was rendering at
**1094 x 269 device px** where its own `aspectRatio:"4/5"` demands 1368 — five times too short,
with everything below the SESHD/date/badges header gone.
**The reported symptom did NOT reproduce, and chasing it found a DIFFERENT bug that did.** At Mo's
exact viewport (402x874 @3, an iPhone 16 Pro) with a real 4-exercise session, the card lays out
correctly in Chromium: 366x451, ratio 0.81, volume and session name visible. What the same probe
showed instead was **`scrollHeight` 621 inside a `clientHeight` 451** — the ratio was forcing 621px
of content into a 451px box and `overflow:hidden` was silently cutting the last **170px**. The cut
section is the **per-exercise PERSONAL RECORDS list**, on a card whose own headline is "NEW PR!".
Nothing looked broken; the card just ended early, which is why it shipped Aug 9 and sat.
**The ratio was safe to delete because the id is vestigial: NOTHING reads `#workout-card`** (grep
returns only the declaration). The image people actually share is built by the SVG builders, so the
on-screen proportions were decorative. Height is content-driven now; 621px box, 0px clipped.
**`flexShrink:0` went on with it, as insurance rather than decoration.** `overflow:hidden` makes a
box's flex `min-height` compute to **0** instead of auto, so under any flex ancestor this card is
free to collapse to header height with its content clipped away — which is exactly the shape of
Mo's report. Chromium lays it out as a block child of the sheet's scroller and never showed it.
**★ AND THE HONEST LIMIT: THERE IS NO WEBKIT ENGINE IN THIS REPO — ONLY CHROMIUM.** So an
iOS-only layout difference cannot be reproduced here at all, the same blind spot as the
`touch-action:pan-y` drag handle and the whole software-keyboard class, where a device recording
outranks the entire battery. The fix makes the height UNCOLLAPSIBLE rather than guessing at what
WebKit does with that box; whether it cures the device symptom is unconfirmed until Mo finishes a
workout on `2026-09-02b` and looks. **Do not record this as fixed-on-device until he says so.**
**★ PROBE LESSON, AND IT COST TWO WRONG DIAGNOSES: I READ THE SCREENSHOT INSTEAD OF MEASURING IT.**
First I identified the wrong panel as the card entirely — because I assumed the image was ~919px
wide when it is **1206x2622**, so every coordinate I reasoned from was scaled wrong and I "saw" the
YOU BEAT LAST TIME card. Then, having found the right one by scanning a pixel column for the
`#0A0A0A` fill, my "3.7% ink below the header" measurement was **nearly vacuous**: it sampled
`top+180..bot` of a box only 269px tall, i.e. the bottom third of an already-squashed card, which is
empty by construction. The two facts that actually held up were the box's measured w/h and the
`scrollHeight` vs `clientHeight` gap. **Measure the image (a canvas + a pixel scan), and check the
window you sampled is inside the thing you meant to sample.** This is the third instance of the
documented "screenshot, then measure the thing you think you saw" rule.
Sim: **`pw_finishcard`** — seeds FOUR exercises on purpose (a one-exercise session produces content
short enough that the old ratio happened to fit, so a thin fixture cannot see this bug at all) and
asserts `scrollHeight === clientHeight`, that no text node falls outside the box, `flex-shrink:0`,
and `aspect-ratio:auto`. Red-proofed at 4 failures naming the exact cut text ("Barbell Row",
"WEIGHT + EST. 1RM + VO", …) with the "card is on screen" control staying green.
**★ One of its own checks was vacuous and is worth keeping as a warning:** "the PERSONAL RECORDS
section renders" stayed **PASS** during the red proof, because the HEADING sits inside the box while
its CONTENTS spill out of it. A presence check on a section title cannot see a section being
clipped; the `scrollHeight` comparison is the only load-bearing assertion in the file.

## ★★ THE PUBLIC PROFILE NO LONGER PUBLISHES A CLOCK TIME (Sep 2) — the Strava-shaped fix
Mo, on the inference audit: "having people find the arrival time is really creepy." He is right,
and the fix is the two-half pattern `public_profiles` already established.
**The leak was the pairing, not any one column.** `workout_history` was readable by
`owner OR profile_is_public(user_id) OR accepted follower`, and it carries `created_at` (the exact
finish INSTANT) alongside `duration_secs` — subtract and you have the arrival time of every session
ever logged, available to a caller holding nothing but the public anon key. Measured on real
non-migrated rows: **Friday finishes spread 1 minute, Tuesday 3 minutes**, derived arrival ~09:40.
Neither column is sensitive alone, which is exactly why nothing flagged it.
**Half 1 — the TABLE stops being public.** The SELECT policy is now `owner OR accepted follower`
(the block check unchanged); `profile_is_public(user_id)` is gone from it. **Half 2 — a
column-limited VIEW**, `public_workouts`: `id, user_id, day_name, exercises, unit, workout_date`,
joined to `profiles` on `is_public = true` and carrying the same `is_blocked_between` check.
Columns are listed EXPLICITLY for the reason `public_profiles`' own comment gives — a sensitive
column added to `workout_history` later must not leak automatically. Deliberately absent:
`created_at` (the leak), `duration_secs` (pairs with any timestamp to give arrival), `hr_summary`
(health data), `note` (free text; see below).
**Verified by ROW COUNT as four different callers, never by catching an exception:** signed-out
reads of `workout_history` went **69 -> 0** while `public_workouts` still returns 69; the owner
still reads 69; an **accepted follower still reads 69 WITH `created_at`**, which is what keeps
Friends Activity (`DiscoverScreen`, the only cross-user reader that needs a timestamp) working; and
a signed-in NON-follower now gets 0 from the table and 69 from the view.
**Followers were deliberately NOT narrowed.** They are people you approved, and every social app
shows friends exact times. The creepy case is the unauthenticated one.
**A side effect worth knowing: this shrank two of the "latent" findings by itself.**
`workout_history.note` and `hr_summary` are no longer reachable by a stranger at all — the column
is on a table the public can no longer read AND is absent from the view — so a future edit that
populates `note` now reaches accepted followers only, not the world.
**What deliberately SURVIVES, measured rather than assumed:** a workout you SHARE still carries a
public `posts.created_at`, set at share time. 56 of 69 sessions were shared, so the path is well
used — but per-weekday spread on shared posts is **20-231 minutes** against the finish times' 1-3,
because people share whenever they get round to it (one post landed at 00:17). So the acute leak —
a +/-3-minute arrival time derived from data nobody chose to publish — is closed, while a rough
window remains for posts the user explicitly published, which is the normal understood trade of
pressing Share. Stripping timestamps from social posts would be a strange product change; not done.
**Sim: `pw_publicprofile`** — drives the real `/u/` page and asserts it queries `public_workouts`
and NOT `workout_history`, asks for no `created_at`/`duration_secs`/`hr_summary`, orders by
`workout_date`, still renders the profile and the workout row with its date, and that **no `HH:MM`
appears anywhere on the page**. Red-proofed at 5 failures against the pre-fix client, with the
"profile still renders" control staying green — which is what separates a real failure from a
broken fixture. The RLS half cannot be seen from a browser at all and is covered by the role-sims
above; the suite guards the client half, where a regression would silently query a table that now
returns `[]` and render an EMPTY list rather than an error — the failure nobody reports.

## ★★ THE PUBLIC PROFILE NO LONGER PUBLISHES A CLOCK TIME (Sep 2) — the Strava-shaped fix
Mo, on the inference audit: "having people find the arrival time is really creepy." He is right,
and the fix is the two-half pattern `public_profiles` already established.
**The leak was the pairing, not any one column.** `workout_history` was readable by
`owner OR profile_is_public(user_id) OR accepted follower`, and it carries `created_at` (the exact
finish INSTANT) alongside `duration_secs` — subtract and you have the arrival time of every session
ever logged, available to a caller holding nothing but the public anon key. Measured on real
non-migrated rows: **Friday finishes spread 1 minute, Tuesday 3 minutes**, derived arrival ~09:40.
Neither column is sensitive alone, which is exactly why nothing flagged it.
**Half 1 — the TABLE stops being public.** The SELECT policy is now `owner OR accepted follower`
(the block check unchanged); `profile_is_public(user_id)` is gone from it. **Half 2 — a
column-limited VIEW**, `public_workouts`: `id, user_id, day_name, exercises, unit, workout_date`,
joined to `profiles` on `is_public = true` and carrying the same `is_blocked_between` check.
Columns are listed EXPLICITLY for the reason `public_profiles`' own comment gives — a sensitive
column added to `workout_history` later must not leak automatically. Deliberately absent:
`created_at` (the leak), `duration_secs` (pairs with any timestamp to give arrival), `hr_summary`
(health data), `note` (free text; see below).
**Verified by ROW COUNT as four different callers, never by catching an exception:** signed-out
reads of `workout_history` went **69 -> 0** while `public_workouts` still returns 69; the owner
still reads 69; an **accepted follower still reads 69 WITH `created_at`**, which is what keeps
Friends Activity (`DiscoverScreen`, the only cross-user reader that needs a timestamp) working; and
a signed-in NON-follower now gets 0 from the table and 69 from the view.
**Followers were deliberately NOT narrowed.** They are people you approved, and every social app
shows friends exact times. The creepy case is the unauthenticated one.
**A side effect worth knowing: this shrank two of the "latent" findings by itself.**
`workout_history.note` and `hr_summary` are no longer reachable by a stranger at all — the column
is on a table the public can no longer read AND is absent from the view — so a future edit that
populates `note` now reaches accepted followers only, not the world.
**What deliberately SURVIVES, measured rather than assumed:** a workout you SHARE still carries a
public `posts.created_at`, set at share time. 56 of 69 sessions were shared, so the path is well
used — but per-weekday spread on shared posts is **20-231 minutes** against the finish times' 1-3,
because people share whenever they get round to it (one post landed at 00:17). So the acute leak —
a +/-3-minute arrival time derived from data nobody chose to publish — is closed, while a rough
window remains for posts the user explicitly published, which is the normal understood trade of
pressing Share. Stripping timestamps from social posts would be a strange product change; not done.
**Sim: `pw_publicprofile`** — drives the real `/u/` page and asserts it queries `public_workouts`
and NOT `workout_history`, asks for no `created_at`/`duration_secs`/`hr_summary`, orders by
`workout_date`, still renders the profile and the workout row with its date, and that **no `HH:MM`
appears anywhere on the page**. Red-proofed at 5 failures against the pre-fix client, with the
"profile still renders" control staying green — which is what separates a real failure from a
broken fixture. The RLS half cannot be seen from a browser at all and is covered by the role-sims
above; the suite guards the client half, where a regression would silently query a table that now
returns `[]` and render an EMPTY list rather than an error — the failure nobody reports.

## ★★ THE PRIVACY-BY-INFERENCE AUDIT (Sep 2) — the leak is the SCHEDULE, and the OG card never worked
Not "can a stranger break in" (the Sep 1 rounds settled that) but "what can a stranger DERIVE from
what we publish on purpose". That is the class that has actually hurt fitness apps — Strava's 2018
heatmap traced military bases with no account compromised anywhere. Seshd has no GPS, so the
equivalent axis here is TIME.
- **★ A PUBLIC ACCOUNT PUBLISHES ITS WEEKLY ABSENCE WINDOW, AND NOTHING IN THE UI SAYS SO.**
  `workout_history` is `owner OR profile_is_public OR accepted follower`, and it carries
  `created_at` (the finish instant) plus `duration_secs` — so subtracting one from the other gives
  the arrival time of every session, for the whole history, to an UNAUTHENTICATED caller holding
  only the public anon key. Measured on real non-migrated rows: **Friday finishes spread 1 minute
  (10:39-10:42), Tuesday 3 minutes (10:35-10:40)**, derived arrival ~09:40 on weekday mornings.
  Nobody ticking "public profile" is thinking "I am telling strangers when I am reliably not home".
  **This is not a broken policy — it is the feature working exactly as designed**, which is what
  makes it the Strava shape rather than a bug. Options if it is ever worth acting on, cheapest
  first: publish `workout_date` (a DAY) rather than `created_at` (an instant) to non-followers;
  or round the timestamp; or say plainly on the toggle what "public" publishes.
- **★ THE `/u/` LINK-PREVIEW CARD HAS NEVER WORKED, AND IS PRIVACY-POSITIVE BY ACCIDENT.**
  `api/profile-og.js` queries the BASE `profiles` table with the anon key. `profiles` is owner-only
  under RLS and the endpoint holds no user JWT, so `auth.uid()` is NULL and the query returns **0
  rows every time** — measured as `anon` with ALL THREE accounts public: base `profiles` -> 0,
  `public_profiles` -> 3. Every profile link ever shared has unfurled as the generic "Seshd - Lift
  heavy. Track everything." card. `PublicProfileView` in App.jsx does the SAME lookup against
  `public_profiles` and works — one feature, two implementations, one of them reached for the wrong
  table. **The fix is one word** (`profiles` -> `public_profiles`, whose own
  `is_public = true OR auth.uid() IS NOT NULL` filter returns only public rows to an anon key), but
  it INCREASES what is published, so it is a product decision, not a repair to make silently.
  **★ DECIDED, Sep 2: LEAVE THE CARD GENERIC — DO NOT "FIX" THIS.** Mo's call once the trade was
  put to him: the repair would start showing a person's real name and bio inside every
  iMessage/WhatsApp/Twitter preview of a shared link, forwarded anywhere, with no way for them to
  know. The dead fetch is DELETED rather than left in place (code that looks like it fetches and
  silently cannot is the class this repo keeps getting bitten by, and it cost a Supabase
  round-trip per unfurl); `api/profile-og.js` now carries the decision, the measurement and the
  one-line path back. Note the human path is unaffected either way — the endpoint still redirects
  into the SPA, which reads `public_profiles` itself and renders the real profile. This file is a
  serverless function, NOT part of the web bundle, so changing it needs a push but no OTA republish.
- **"PRIVATE" PROTECTS YOUR CONTENT, NOT YOUR SOCIAL GRAPH.** `follows_select_scoped` reveals an
  edge when EITHER end is public, so a private account's follows and followers are readable
  whenever their friends are public — and since public is the interesting setting, that is most of
  the graph. Same for a private account's COMMENTS on public posts (username + text, measured: 1
  visible). Both match Instagram's model and are defensible; the thing not to do is let the UI
  imply more than that. Pending requests ARE properly private — the policy's third clause requires
  `status='accepted'`, so only the two parties see a pending row (settled from the policy text,
  because the row COUNT was vacuous at 0 pending rows).
- **`PublicProfileView`'s `limit=5` IS COSMETIC — RLS ALLOWS THE LOT.** The UI asks for 5 recent
  workouts; a hand-written REST call with the same public key returned **69**. Never read a client
  `limit` as a privacy control.
- **Latent, not live:** `posts.location` is FREE TEXT the user types (there is no geolocation call
  anywhere in the app) and is used by **0 of 88** posts — but it is published to strangers on a
  public account, and "Gold's Gym" beside a 3-minute-wide Tuesday is a different fact from either
  alone. And `workout_history.note` exists as a column while every write path sends `""` — verified
  at all four finish call sites, the offline-queue replay, and the guest migration (whose `sess.note`
  is itself always `""`), with **0 of 123 rows** carrying one. The column is a loaded gun pointing at
  a public table; a future edit that populates it publishes free text with nothing to catch it.
**VERIFIED CLEAN, so it is not re-litigated:** `public_profiles` is 14 columns with no email, push
token, body log, age or workout notes; the base `profiles` table returns 0 rows to `anon` even with
every account public; `messages` and `groups` return 0; and against a DELIBERATELY private account a
signed-out viewer got 0 for findability, posts, workout_history, personal_records, comments-on-their
-posts and kudos — i.e. the Aug-25 comments/kudos three-way fix genuinely holds. The OG endpoint
HTML-escapes its output, strips the id to `[\w-]`, and embeds a STATIC image, so no avatar URL and
no tracking pixel reaches a third-party unfurler.
**★ AND THE PROBE LESSON, WHICH IS THE ONE THAT NEARLY PRODUCED A FALSE ALARM: THE FIRST ANON SWEEP
REPORTED ALL 17 COMMENTS AND ALL 25 KUDOS READABLE SIGNED-OUT, WHICH READS EXACTLY LIKE THE AUG-25
FIX HAVING REGRESSED.** It had not. **All three accounts in the database are `is_public = true`**, so
there was no private data for the check to fail against — a fixture that cannot fail, arrived at
through the DATA rather than through a bad selector. Only re-running it against an account
deliberately flipped private settled it. Check what the fixture makes POSSIBLE before believing
either a red or a green.

## ★★ THE FINISH FLOW: FOUR STACKED EXITS BECAME TWO PAIRED ROWS, AND A DIALOG STOPPED BEING A SHEET (Sep 4)
Mo, from two device screenshots: the share sheet "still feels off... maybe 'share to feed' and
'groups only' should be next to each other. Also lots of empty space at the bottom." And of the
confirm before it: "we get asked to 'save & send to groups' which feels redundant, so maybe remove
that one and make that pop up in the middle of the screen instead of the bottom."
- **★ THE EMPTY SPACE WAS A HIERARCHY PROBLEM WEARING A PADDING PROBLEM'S CLOTHES.** The footer was
  four full-width stacked exits — Share to Feed / Groups Only / Don't share / Undo finish & edit —
  **199px** of static footer under a `flex:1` scroller, so every one of those pixels came out of the
  share card, and the two quiet text links floated over the safe-area band with nothing under them.
  Pairing them says what they ARE: row one is the two share DESTINATIONS (a choice, so side by side,
  with fill-vs-outline carrying which is primary), row two is the two ways to leave without sharing
  (both quiet text, separated by a dot). Measured **199px → 111px**, scroller **588 → 676**.
  This is the SECOND time this footer has been the answer to "the card looks squished AND there's
  dead space" — the first was the 160px toast reservation. The footer is static and the scroller is
  `flex:1`; that arithmetic is the whole file.
- **The label shortens only when there is a sibling.** With groups, the buttons read "Feed" /
  "Groups only" — as a pair they read as two destinations, and "Share to Feed +2" does not fit half
  a screen. With NO groups the slot holds a full sentence of hint copy, which cannot be squeezed to
  half width, so Share to Feed keeps its full width and its full label and the hint stays a
  full-width row below. **Side-by-side is conditional on there being something to sit beside.**
- **The bottom pad went `env(...) + 10` → `max(env(...), 14px)`.** The last row is a low-stakes text
  link; it needs to clear the home indicator, not sit 10px above it.
- **★ `<Sheet>` GAINED A `center` VARIANT RATHER THAN THE CONFIRM BEING HAND-ROLLED.** A modal
  question interrupts you; a bottom sheet is a surface you came to. Anchored at the bottom edge the
  confirm left a band of empty sheet under "Keep going" — which is what Mo saw. Only the anchor and
  the entrance differ (a sheet slides up from off-screen; a dialog has no edge to come from, so it
  settles with scale+fade), and everything else — mount delay, backdrop fade, unmount timer, portal,
  the `min()` maxHeight clamp — is shared, per the every-sheet-goes-through-Sheet rule.
  **The documented `alignItems:center` top-clipping trap is real here and is held off by that
  maxHeight clamp**, which every panel already gets; a centred caller whose content could exceed it
  needs its own scroller, not a taller cap.
- **★ AND THE CENTRED DIALOG SHIPPED FULL-WIDTH FIRST, BECAUSE THERE IS NO GLOBAL `box-sizing`
  RESET.** `width:calc(100% - 44px)` measured **400px on a 402px viewport** — the declared 358 plus
  40px of padding plus 2px of border — so the "centred card" was edge to edge and only the corner
  radius said otherwise. I would not have caught it by reading; the screenshot looked *slightly*
  wrong and `getBoundingClientRect` said exactly how. `src/App.css` held this repo's only
  `box-sizing:border-box` and was deleted as dead, which is how the whole class survives. `boxSizing`
  is scoped to the centred branch DELIBERATELY: adding it to the bottom-sheet branch would narrow
  every sheet in the app by its own horizontal padding and reflow content laid out against today's
  width. (Bottom sheets are consequently ~4px over-viewport today. Pre-existing, cosmetic, left.)
- **★ REMOVING THE BUTTON MEANT REMOVING THE FEATURE, OR RECREATING THE `showGroupShare` DISEASE.**
  "Save & send to groups" was the ONLY caller of `setShowGroupShare(true)` — the picker whose entire
  six-week life as dead UI is the reason `sim_deadui` exists. Deleting the button alone would have
  left a complete picker sheet, a `finishWorkout` fast path and two state hooks that nothing can
  reach, i.e. the exact shape, reintroduced by the fix for the redundancy. So the picker sheet, both
  state vars, the `groupShare` parameter and both of its now-provably-false branches went with it.
  **And `sim_undef` caught the survivor** — a `setShowGroupShare(false)` inside `finishWorkout`,
  which `npm run build` compiled clean and which would have thrown a ReferenceError on **every
  finish**. Deleting anything is a survivor-reference hunt; the grep is the cheap version and the
  sim is the one that actually found it.
- **Guard: `pw_finishcard`** grew nine checks — the confirm is centred (gap above ≈ gap below, both
  non-zero), inset from the edges, offers exactly two answers and none of them says "send to
  groups"; the footer's four actions resolve to exactly TWO measured rows, with the share pair
  sharing a row at roughly half width each. Geometry rather than DOM shape, so a restyle that keeps
  the layout stays green. Red-proofed at **8 failures** against the pre-change build with every
  control check — the confirm renders, the card is on screen, all four actions present, the clipping
  assertions — staying green.
- **★ THE TWO SHARE BUTTONS CARRY `data-share-target="feed" | "groups"`, AND THAT IS A CONTRACT.**
  Their LABELS are now conditional — "Feed" beside a sibling, "Share to Feed" when alone — so the
  text a suite matches on depends on whether the fixture's user is in a group. `pw_pumppic` and
  `pw_grouponly` both selected on `/share to feed/i`, both silently stopped matching, and both
  reported the APP broken (no photo uploaded, no group post written) when nothing was wrong with
  it. Same shape as the theme picker's `data-theme-option`, and the same fix: a stable hook beats
  text. Restyle and relabel around these; do not go back to matching the words.
  **Its fixture needed a group, and seeding one into `localStorage` was not enough**: `loadUserData`
  replaces `groups` wholesale from the server, so the sheet rendered the no-groups layout and the
  suite reported the app broken rather than the fixture thin. Seed through the STUB. A groupless
  fixture cannot see the two-up row at all — the same shape as every other one-shape fixture in this
  file.

## ★★ COACH LINKS (Sep 4) — the cheap demand test for the trainer tier, and it is NOT a follow
Mo asked to brainstorm revenue before releasing. The parked trainer-tier note already said the
viewing half is nearly free and that a read-only "share my log" code is the way to test demand
without a subscription, an Apple cut or a new access class. Built.
**A COACH LINK is a revocable, read-only grant over ONE athlete's training log.** Deliberately not
a follow: a follow is social, reads as mutual, and grants the feed and profile, while a coaching
relationship needs none of that and needs the one thing a follow cannot give — the athlete revoking
alone, instantly, without it being a social act. **Scope is exactly two tables**, `workout_history`
and `personal_records`. Not posts, not messages, not the body log, not the private profile columns.
The value of a narrow grant is that handing the code to the wrong person is survivable; if it ever
grows a third table, re-run the role-sim.
**★ AND MY FIRST RLS DRAFT LET A COACH GRANT THEMSELVES ANY ATHLETE'S LOG.** The coach's UPDATE
policy checked `coach_id = auth.uid()` in both USING and WITH CHECK — which the coach still
satisfies after rewriting `athlete_id` to any uuid they like. **An RLS `WITH CHECK` constrains the
ROW, not which COLUMNS moved**, so a policy cannot express immutability; a trigger can.
`trg_coach_link_immutable` pins every column except `revoked_at`, and the redeem RPC (SECURITY
DEFINER) bypasses it through a `set_config(..., is_local => true)` flag scoped to that one
statement. Caught by writing the escalation probe before believing the policy — it is the check
that returned `BLOCKED`.
**★ AND THE `profile_is_public` SCAR FIRED TWICE IN ONE SITTING, WHICH IS THE THIRD AND FOURTH
TIMES IT IS RECORDED HERE. An RLS policy calls its helpers with the CALLER'S privileges**, so
revoking EXECUTE on `is_active_coach_of` does not harden the policy — it breaks every read of the
table with `42501 permission denied for function`. It needs a grant for **every role that reads the
table, `anon` included**: without it a signed-out read of `workout_history` went from "0 rows" to a
hard error, which is a louder and worse failure than the one being prevented. What makes the grant
safe is the SHAPE — the function takes only the athlete and reads the coach from `auth.uid()`, so a
caller can only ask "am I coaching X?", a fact they could establish by attempting the read anyway.
The two-argument form I wrote first would have let any signed-in user enumerate who coaches whom.
**Verified by ROW COUNT as five callers, in a transaction that restored everything** (checked
after: follows back to 2, `is_public` back to true, zero test rows): no link -> 0; unredeemed link
-> 0 and the outstanding code is not enumerable by the coach; redeemed -> 73 workouts and 61 PRs;
scope -> 0 third-party DMs and 0 base-profile rows; revoked -> 0 immediately; anon -> 0; unrelated
signed-in user -> 0. **Both masks had to be removed first or the whole thing is vacuous** — every
account in this database is `is_public = true` (which alone grants the PRs) and every pair already
follows (which alone grants the log). The first run reported two false failures for exactly that
reason, and a third because `set local role anon` was issued while the coach's JWT claims were
still set, so `auth.uid()` kept returning the coach.
**Sim: `pw_coachlink`** (15 checks) — the DB half is role-sim territory that no browser can see, so
this guards the CLIENT half, where the failure is quiet: a mint that never reaches the server, a
revoke that only updates local state, or a screen rendering an empty list because the query names a
table that no longer exists. It asserts the WRITE, not the toast.
**★ AND THREE OF ITS OWN CHECKS WERE WRONG BEFORE THEY WERE RIGHT, ALL DOCUMENTED CLASSES:**
`force: true` **skips scrolling into view**, so the mint button — at the bottom of a scrollable
column — was clicked at a coordinate outside the viewport and something else received the event:
no error, no request, and the check read as "minting does not work" when the app was fine (scroll
first, then click normally). Two checks passed with ZERO writes ("never a DELETE", "the code left
the screen" — both satisfied by nothing having happened) and are now gated on a code actually
having been minted. And the confirm check failed for a REAL bug it found: `confirmAction` takes
`confirmLabel`, and I passed `confirmText`, which is silently ignored — so both destructive sheets
fell back to a generic "Confirm" instead of "Remove"/"Delete code".
**And the stale-bundle trap again:** the guard reported the screen crashing with `ReferenceError:
unit is not defined` after I had already fixed it in source — `npm run build` had not been re-run,
so it was measuring the old chunk. `sim_undef` had caught the real thing first, but only when read
by EXIT CODE: three greps for its verdict matched per-file PASS lines instead, which is the
`tail -1` scar for the third time in this file. **Read the exit code.**

## ★★ THE APP COULD NOT SAY WHICH NATIVE BUILD IT WAS (Sep 4) — and that blocked a release call
Mo asked whether to release the already-approved app to friends. The answer turns on ONE fact and
the app could not report it: **Settings showed only the OTA bundle**, which changes several times a
day and carries all the web code, and never the NATIVE SHELL, which changes only on a Mac day and
is what decides whether push notifications, HealthKit and universal links work at all. `client_errors`
had the same blind spot — `app_version` carried the bundle alone, so a native-shell failure was
unattributable to a build.
**★★ AND THE SYMPTOM THAT PROMPTED IT WAS MISDIAGNOSED BY ME, TWICE OVER — PUSH WAS NEVER BROKEN.**
`capacitorDidRegisterForRemoteNotifications not called` fires 30 times in `client_errors` and I
read it as a failed push registration, recommended holding the release, and wrote that here as
fact. **Both wrong, and the plugin's own source says so.** That string is emitted by
`getDeliveredNotifications` / `removeDeliveredNotifications`
(`PushNotificationsPlugin.swift:126,143`), NOT by `register()` — it means the plugin's
`appDelegateRegistrationCalled` was still false at the moment one of those was called, which on the
foreground badge-clear path is a **RACE**, not a failure. The decisive measurement: `mhaggag` holds
a real **64-character APNs token**, so registration has been working the whole time, on the very
build that produced the errors (native **1.0 (15)** — newer than the repo's `CURRENT_PROJECT_VERSION
= 13`, because Xcode auto-increments on archive, so the installed shell postdates the Aug-25
entitlements commit and carries them).
**The real bug is one line and is OTA-fixable: A SYNCHRONOUS `try/catch` CANNOT CATCH A REJECTED
PROMISE.** Both call sites were `try { PN.removeAllDeliveredNotifications?.(); } catch (e) {}` — the
catch only ever covered a synchronous throw, so the rejection escaped to `unhandledrejection` and
was reported as a crash on every launch. `?.catch?.(() => {})` added at both. Proven by driving both
shapes: bare try/catch -> 1 unhandled rejection, with `.catch()` -> 0.
**The lesson is the one this file keeps repeating and I keep paying for: READ WHAT EMITS AN ERROR
BEFORE BELIEVING WHAT IT SAYS.** The message named registration; the code that raises it has nothing
to do with registration. Same shape as the keyboard week — the answer was in the plugin's Swift
source both times, and both times I reasoned from the symptom instead of opening it.
**So no Mac day is required to release**, and HealthKit was never in question either (real Body
Battery readings, 2 accounts with a `body_log`).

`@capacitor/app` was already a dependency and `getInfo()` was never called. It is read at boot into
`_nativeBuild` now, rendered under the bundle id in Settings ("app 1.0 (9)"), and stamped on every
device report as `<bundle> / native <version> (<build>)`. Sim: `pw_nativebuild`, which stubs
`App.getInfo` the way a device supplies it so the REAL boot path runs — a guard reading a value the
app sets for itself would test nothing. Red-proofed by hiding the row.
**Note HealthKit is NOT affected and that was checked rather than assumed**: Mo has real Body
Battery readings and 2 accounts carry a `body_log`, so that permission survived on the same shell.
It is specifically push.
**★★ PUSH IS DEVICE-CONFIRMED END TO END (Sep 4, Mo: "Just got 4").** All four notification types
were fired from `seshdreview` to `mhaggag` ~10s apart and ALL FOUR ARRIVED on the phone: DM
(`send-message-push`), kudos, comment and follow (`send-activity-push`). `net._http_response`
recorded 200 for every one, including an explicit `{"apns":200}` — so the whole chain is proven:
row -> DB webhook -> edge function -> APNs -> lock screen. That also rules out the documented
environment trap (a build registering against sandbox while the key is production-only, which sends
cleanly and delivers nothing). The fifth type, the weekly streak reminder, rides the same
`send-activity-push` path as the three that landed.
**How to re-run it** (all four triggers verified enabled: `send_message_push_trigger`,
`send_kudos_push_trigger`, `send_comment_push_trigger`, `send_follow_push_trigger`): insert one row
per table from a second account, `pg_sleep(10)` between them so they are distinguishable, then read
`net._http_response`. **The follow is the one to be careful with** — the row usually already exists,
so firing it means DELETE + re-INSERT; capture `status` first and restore it after, or the test
silently rewrites a real relationship. Clean up the DM/kudos/comment afterwards and LEAVE the
follow, which the test did not create. Verified after: 0 leftover rows, follow back to exactly 1
row at `accepted`.
**The release decision this fed, resolved:** Mo read `app 1.0 (15)` off the new Settings line; the
shell postdates the entitlements and holds a valid APNs token, so the approved build is fine to
release. The native-build readout stays valuable regardless — it is what turned "we cannot tell"
into a number in one relaunch, and every device report now carries it.

## The post-keyboard cleanup (Sep 4) — three leftovers, and the one that had been wrong for a week
Mo: "clean them, can do a code clean up if you think its right." The three backup tables are
DROPPED (`demo_shift_backup_20260830`, `demo_shift_kudosfix_20260830`,
`persona_wipe_backup_20260831`) — verified first that **0 personas remain**, so two of them insured
rows that no longer exist and the third was the wipe's own rollback for a corpus nobody wants back.
No backup tables remain in `public`, and three advisor INFO notices went with them.
Code side, all three were real rather than tidying:
- **`--seshd-kb-ms` was READ in three places and PUBLISHED nowhere.** The duration was dropped from
  `setKb` once the plugin source showed `keyboardWillShow` sends only `{keyboardHeight}` — so the
  variable could only ever resolve to its own 250ms fallback while reading as if it were dynamic.
  Replaced with a literal `250ms` plus the reason. **A variable that cannot vary is worse than a
  constant: it invites the next reader to go looking for what sets it.**
- **`AuthScreen` still carried `useSwipeDismiss(blurIfTextInput)`** — the fourth call site the
  document-level replacement never removed. Not a fight (both fire the same idempotent blur, both
  passive, same 14px threshold), so it was dead weight rather than a bug; but it is exactly the
  shape that makes a future reader think the global handler does not reach that screen.
- **And the comment in App.jsx claiming sign-in "had no gesture at all" was FALSE** — AuthScreen has
  had one since `985dea3`. It was written during the same change that removed the other three
  hooks, so the claim and the survivor shipped together.
**★ THE REMOVAL'S JUSTIFICATION IS NOW PINNED, BECAUSE IT RESTS ON A NON-OBVIOUS FACT.** `AppInner`
early-returns for the auth screen, so "the global handler covers it" is an assumption about a
document-level listener reaching a screen rendered from a different return. `pw_kbinset` drives a
real downward TouchEvent on the sign-in form and asserts focus leaves the input; red-proofed by
neutering the handler's threshold (`focus went INPUT -> INPUT`). If that ever goes red, the deleted
hook has to come back rather than the check being relaxed.
**Fixture note, the same ordering trap twice in one suite:** the signed-in seed is an
`addInitScript`, so it re-runs on every navigation and a `localStorage.clear()` is undone
immediately. Init scripts run in ORDER, so reaching a signed-OUT screen needs a LATER init script
that removes the session keys — the same mechanism the Edit History scene uses to clear the live
workout.

## The new-person walkthrough (Sep 4) — guest mode is sound, and one real piece of friction
Mo: "pretend to be a new person and go through the app, see if anything needs to be changed,
everything works even without registering." Driven end to end at 402x874 with NO session and an
empty store — the emptiness IS the fixture — checking every screen for junk values
(`NaN`/`undefined`/`[object Object]`/`▲ 0%`) and listening for page errors.
**CLEAN, and worth not re-litigating:** welcome -> **"Start Tracking"** (the guest entry point; there
is no "continue as guest" wording) -> guest banner reading "Guest mode / Data saved on this device
only / Save progress" -> Workout, Exercises, History, Discover and Profile all render real,
specific empty-state copy -> Quick Start -> Add Exercise (full library, categories) -> log 135x8
through the NumberPad -> tick done -> Finish -> "Finish workout?" confirm -> summary, and
**`seshd_v1.history` gains the session**, so a guest's workout genuinely persists locally. Zero page
errors, zero junk values on any screen. The plate maths ("PER SIDE (45 lbs bar) 1x45"), e1RM 171 and
the 1,080 lbs volume were all correct on the way through.
**★ RESOLVED Dec 9 2026: every set now opens the rest timer MINIMIZED (a `minimized: true` stamp where the timer starts), so the finding below is history. Check the code before quoting it.** **★ THE ONE FINDING: AFTER TICKING A SET THE REST TIMER OPENS FULL-SCREEN AND COVERS `Finish`.**
Hit-tested, not eyeballed: with the timer up, `elementFromPoint` at the centre of the Finish button
returns the timer overlay, `blocked: true`. Tapping its **Minimize** control clears it
(`blocked: false`) and Finish then works normally. So it is friction, not breakage — but the shape
is bad for a first-timer: you tick your last set, the screen is taken over by a 2:00 countdown, and
the button you are looking for is behind it. Not raised as a bug by Mo in months of use, because he
knows to minimise it. **Product decision, deliberately NOT changed unilaterally** — when the timer
takes the screen affects every workout, not just the first.
**★ AND FOUR OF MY OWN PROBE BUGS, EVERY ONE ALREADY IN THIS FILE:** the guest entry point is
"Start Tracking" and I searched for "continue as guest", so the first run reported the whole app
broken; the NumberPad's close key is `aria-label="Hide keypad"`, not a "Done" text button, and my
`if (count())` guard let that step SKIP SILENTLY rather than fail; returning to the Workout tab from
Profile lands on the remembered sub-tab (History), which read as "no Quick Start"; and worst,
**"is `Discard` still in `innerText`?" cannot tell a finished workout from an unfinished one**,
because an overlay does not remove the DOM beneath it — the confirm sheet was open at z=200 the
whole time and I reported Finish as broken three times before asking what was actually PAINTED.
A guard that greps `innerText` for a word the covered screen also contains is worth nothing.

## Sweep #10 (Nov 27, 2026): clean, and the first real activation numbers
**Postgres: zero errors** (83 log lines in 24h, all LOG; the 6 `08P01` are realtime replication
reconnects, not app errors). Auth: two `email_not_confirmed` 400s from one new signup a minute apart,
then a confirmed sign-in. That is the Nov 23 "Resend confirmation" path doing its job.
`client_errors` 103, newest Nov 15, none in 7 days. Storage 28 objects / 31 MB, **0 orphans**.
Orphaned `member_ids` 0. pg_net tripwire correct (not exposed / 0 wrappers / guard 1).
`code_redeem_failures` 0. Advisors: nothing new beyond the documented deliberate set, plus two
leftover backup tables (`demo_backup_20260918`, `demo_shift_backup_20260913`) that can be dropped
whenever. The 3 `reports` rows are all test reports (2 from `seshdreview`, 1 from Mo), still `open`.
**Activation (step 7), still under the ~20-signup threshold, so a baseline, not a verdict:** 5
non-staff signups in 12 weeks, 4 of them since Nov 16. 1 logged a workout within 7 days (alexlifts,
the Muse test account, so arguably not organic). The other 4 confirmed their email, signed in once,
logged nothing, followed nobody and never came back. With n=4 that is not a pattern, but it is the
number to watch: every organic signup so far stopped after the first session.

## ★ Sweep #9 (Sep 6, 2026) — ZERO Postgres errors, and the push fix is confirmed by USE
**Postgres errors: none at all.** 49 log lines in 24h, every one severity `LOG` — no ERROR, no
FATAL, no WARNING. The trend across sweeps is 1,650 -> 953 -> 83 -> 58 -> 31 -> 9 -> 2 -> **0**.
Auth clean: 7 sign-ins all 200, one `400 Invalid login credentials` (a single typo, not a spike),
no reset-email failures.
**★ THE PUSH-REGISTRATION ERROR STOPPED, AND "NO NEW ERRORS" WAS CHECKED AGAINST USE RATHER THAN
ASSUMED.** That message fired 30 times, last at 2026-09-04 01:10 on bundle `2026-09-04a`; the
`.catch()` fix shipped in `2026-09-04d`. Zero since — and the app has genuinely RUN in that window
(7 sign-ins in 24h, a logged workout, a PR update, a kudos, 10 notifications), which is what turns
silence into evidence. `client_errors` flat at 102 rows. Ask what the absence of an error would look
like on an idle phone before crediting a fix for it.
**Storage/tables clean:** 26 objects across the three buckets (~30.7MB) with **0 orphans in all
three** (each object's folder segment resolved back to a live `profiles`/`groups` row); tables all
proportionate to 3 profiles, `posts` at 3.1MB/89 rows still the largest thing in the database;
orphaned `member_ids` **0**; `code_redeem_failures` 0 rows so the opportunistic cleanup works; no
backup tables left (the Sep 4 drop held). **pg_net tripwire all three correct** (not exposed / 0
wrappers / guard = 1).
**Advisors: nothing new that is not deliberate.** Two new entries, both from the coach-link work
(`is_active_coach_of`, `redeem_coach_code`) and both expected — the anon EXECUTE on the first is
LOAD-BEARING, since RLS policies call it with the CALLER'S privileges and revoking it would break
reads with 42501 rather than harden anything (the `profile_is_public` scar, third instance).
**One new minor item:** `coach_links` carries two permissive UPDATE policies ("athlete revokes own
coach link" + "coach may remove themselves"). Unlike the known `workout_codes` duplicate these are
two genuinely DIFFERENT grants that merely share role+action, so an `OR` would satisfy the linter;
consolidate whenever that table is next touched, not on its own.
**Baseline for the next run:** 0 Postgres errors, 102 `client_errors`, 26 storage objects, 3 profiles.

## ★ Sweep #8 (Sep 4, 2026) — two Postgres errors in 24h, and both are mine
**Postgres: 169 LOG, 2 ERROR, and both ERRORs are `app = mgmt-api`** — my own MCP probes from the
previous day (42703, undefined column). **Zero user-generated errors**, the third clean sweep in a
row. Auth: 53 `/token` calls, all 200, no failures, no reset-email errors.
**Tripwire (step 6) all three correct:** `net_is_rest_exposed_BAD` false, `public_wrappers_BAD` 0,
`pgnet_guard_MUST_BE_1` = **1**. Orphaned `member_ids`: **0**. Orphaned storage objects: **0**
across all three buckets (26 objects) — checked by resolving each object's own folder segment back
to a live `profiles` / `groups` row. `code_redeem_failures` 0 rows, so the opportunistic cleanup
still works. Table sizes proportionate to 3 profiles; `posts` at 3.1 MB / 88 rows is the workout
jsonb and is still the largest thing in the database.
**Advisors: nothing new that is not deliberate.** `public_workouts` now appears as a SECURITY
DEFINER view — that is the Sep 2 privacy fix and is intentional, same as `public_profiles`.
Everything else is the standing documented set (the two redeem RPCs, `profile_is_public`,
`ai_quota_consume`, `group_image_member_check`, `ai_usage` + `code_redeem_failures` RLS-with-no-
policy, pg_net in public, leaked-password protection needing a paid plan).
**★ `client_errors` IS THE INTERESTING PART, AND IT CONFIRMED A FIX RATHER THAN FINDING A BUG.**
102 rows cumulative, newest 2026-09-04 01:10. **Every recent row is the same known one** — the
missing push entitlement (`capacitorDidRegisterForRemoteNotifications not called`), which needs a
native rebuild and is unrelated to anything shipped OTA. **No new error class from the keyboard
work**, on a day that shipped four bundles touching every overlay in the app.
And the incidental verification: `app_version` now reads **`2026-09-04a`** / `2026-09-03a` where
every row before Sep 2 read `2026-06-11` — the hardcoded constant that had been stale since June.
The live `_bundleId` read is therefore confirmed working ON DEVICE, which nothing in the battery
could show.
**Housekeeping for Mo, not actioned unilaterally: the three surviving backup tables can now go.**
`demo_shift_backup_20260830` and `demo_shift_kudosfix_20260830` insure a demo-persona corpus that
was DELETED on Aug 31, so they can no longer be restored to anything meaningful;
`persona_wipe_backup_20260831` (240 kB, 266 rows) is the wipe's own rollback and is the only one
with a live purpose, and even that is a month stale. Total ~380 kB against a 5.5 MB schema — drop
them for tidiness and to clear three advisor notices, not for space.

## ★ Sweep #7 (Sep 1, 2026) — the cleanest one yet, and the only errors are my own probes
**Postgres errors: 31 in 24h, and every single one is `app = mgmt-api`** — my own audit probes,
role-sims and rolled-back tests from the same day's security work. **Zero user-generated errors,
and zero 23505** — the `personal_records` duplicate-key story (1,650/day → 953 → 83 → 58 → the
missed call site) stays closed after the Sweep #6 fix. Auth logs quiet: 1 `/token` 400 (my own
deliberate wrong-password test of `username-auth`), 1 `/token` 200, 1 `/recover` 200, 1 Login;
no failed-login spike, no reset-email failures. `client_errors` newest row is **Aug 30**, the known
missing-push-entitlement message (a Mac-day item) — nothing since, and 98 rows is a months-long
cumulative total, not a burst. `code_redeem_failures` and `ai_usage` both at 0 rows, so both
opportunistic cleanups are working. **Orphaned `member_ids`: 0. Orphaned storage objects: 0** across
all three buckets (26 objects) — checked by resolving each object's own folder segment back to a
live `profiles` / `groups` row, which is the check the Aug-29 account-deletion sweep added. Table
sizes all proportionate to **3 profiles** (the persona wipe took it from 8): `posts` 3.1 MB / 88
rows is the workout jsonb and is the largest thing in the database.
**Advisors: nothing new, and every finding is already documented as deliberate** —
`public_profiles` SECURITY DEFINER, the two redeem RPCs, `profile_is_public`,
`group_image_member_check`, plus the two NEW-and-intentional ones from this week (`ai_usage` RLS
with no policy, `ai_quota_consume` SECURITY DEFINER, `authenticated`-only). Known-open unchanged:
pg_net in `public`, leaked-password protection (paid plan), and the two duplicate `workout_codes`
DELETE policies. Performance advisors are all scale artifacts of a 3-user database (unused indexes,
unindexed FKs on tiny tables, `auth_rls_initplan` on `typing_status`/`client_errors`/`feedback`/
`reports`) — nothing to act on until there are real users.
**Step 6, the pg_net tripwire, is now THREE numbers and all three are correct:**
`net_is_rest_exposed_BAD` false, `public_wrappers_BAD` 0, and the new
`select count(*) from pg_trigger where tgrelid='net.http_request_queue'::regclass and
tgname='aaa_pgnet_enqueue_guard'` = **1**. Add that third one to the sweep permanently — the guard
trigger is what makes the unrevokable grant inert, and a guard that silently stops existing is the
disease this whole file is about.
**★ AND THE ONE THING THE GUARD DOES NOT COVER, MEASURED THIS SWEEP: `net._http_response` IS
SELECT-ABLE BY `anon` AND `authenticated`** (verified with `has_table_privilege`; `anon` also holds
USAGE on the `net` schema). That table stores the RESPONSE BODY of every outbound call pg_net has
made — which for this project means webhook and edge-function replies, i.e. exactly the traffic
that carries service-role-authorised results. The enqueue guard stops a caller SENDING a request;
it does nothing about READING what legitimate server-side calls brought back. Same unrevokable
shape as the function grants (owned by `supabase_admin`, and `postgres` is not a member), so it is
not closable from here either. **It is inert for the same single reason: `net` is not in
PostgREST's exposed schema list**, so there is no HTTP route to that table — which is why
`net_is_rest_exposed_BAD` going true is not a "tidy up soon" item but a same-day escalation. Rows
are also short-lived (1 row present at sweep time, newest 20:10 the same evening).

## ★★ Sweep #6 (Aug 31, 2026) — THE personal_records 23505 IS BACK, AND IT IS A MISSED CALL SITE
**150 duplicate-key errors in one 8-second burst**, and this time it is NOT an old bundle
finishing its run: Mo's workout row was written at `15:12:23.650` and the errors ran
`15:12:23.808 → 15:12:31.659` — 158ms later, one POST per entry in his PR map, every one after
the first failing. **The Aug-28 fix named the conflict target at six sites and there were EIGHT.**
The two survivors both used a bare `sb.query("personal_records", …)` rather than
`sb.queueWrite(\`personal_records?on_conflict=…\`, …)`, which is why a grep for the URL pattern
missed them: `saveWorkout`'s PR loop (fires on **every finished workout**, over the whole map) and
the guest→account migration's PR upload. Both now name the target.
**The lesson is the one this file already records about consolidation, applied to a URL: grep for
the CONCEPT, not the variant you already found.** `grep 'personal_records?on_conflict'` reports a
tidy six and tells you nothing about the sites that spell the same write a different way. The
check that would have caught it is `grep -n 'personal_records"'` — the bare-table form.
**Everything else is clean.** Auth logs: 82 logins, all 200, zero errors or reset failures.
`client_errors`: ONE row in 14 days, the known missing-push-entitlement message (a Mac-day item).
`code_redeem_failures`: 0 rows, so the opportunistic cleanup is working. Orphaned `member_ids`:
**0**. **Orphaned storage objects: 0** across all three buckets (26 objects, ~31MB) — the Aug-29
account-deletion sweep is holding. Advisors: no new findings; every one is a documented deliberate
choice (`public_profiles` SECURITY DEFINER, the two redeem RPCs, `profile_is_public`,
`group_image_member_check`, `code_redeem_failures` RLS-with-no-policy) plus the two known-open ones
(`pg_net` in public, leaked-password protection needing a paid plan).
**Demo corpus: fresh enough, no shift needed.** Newest persona post 2-4 days old, every persona 3+
workouts inside the 7-day muscle-map window (`seshdreview` 5). It will need one in ~3-4 days.
**Housekeeping for Mo, not actioned unilaterally: SIX backup tables are now accumulating**
(`demo_shift_backup_20260828`, `demo_shift_backup_20260830`, `demo_shift_kudosfix_20260830`,
`orphan_image_backup_20260829`, `sharecode_rotation_backup_20260828`, `tbar_fix_backup_20260819`).
Each was correct to create; several are past the window they were insurance for. Drop them when
App Review clears.

## ★ Sweep #4 (Aug 29, 2026) — the personal_records fix is CONFIRMED, and account deletion leaked files
**The 1,650/day → 953 → 83 story ends here.** All 58 remaining `personal_records` 23505s landed in
a SINGLE hour (Aug 28 14:00) with 11 hours of silence after — one device on a pre-fix bundle
foregrounding once, replaying its stuck writes, then gone. The fixed client cannot produce that
error at all. The other ~25 errors were all mine (rate-limit tests, role-sims, the blocked
`storage.objects` delete). Auth logs clean, demo corpus fresh, advisors unchanged (the new
`code_redeem_failures` "RLS enabled, no policy" is the intended lockdown), `client_errors` silent
for 7 days.
**★ NEW CLASS FOUND: DELETING AN ACCOUNT CASCADED THE ROWS AND LEFT EVERY UPLOADED FILE BEHIND.**
Five orphaned objects in `images` (~608 kB) — and three belonged to a user id present in NEITHER
`auth.users` NOR `profiles`, i.e. a deleted account whose photos were still sitting at live PUBLIC
urls. `deleteAccount` deletes 13 tables and the auth identity and never touched storage. Fixed in
two halves, because the buckets are keyed differently and only one half can be done safely on each
side:
  * **`images` + `post-images` → the `delete-account` EDGE FUNCTION.** Both key objects under
    `{userId}/`, so the function enumerates exactly the caller's own files from the id it already
    resolves from the caller's own token — no path is ever accepted from the request body, which
    would let one user delete another's uploads. Paged (a long-lived account exceeds one page and a
    silent truncation would leave files behind). Files are cleared BEFORE the identity, and a file
    failure is never fatal: a stranded file is bad, a live login on an account the user asked to
    delete is worse. Counts come back in the reply so a failure is visible.
  * **★ AND THE EDGE-FUNCTION HALF WAS DEPLOYED BUT NEVER COMMITTED — repo and production
    diverged with nothing in the diff to show it.** `supabase/functions/delete-account/index.ts` in
    git had NO storage code at all while the deployed function was already at v2 with the full
    sweep. Anyone running `supabase functions deploy delete-account` from a clean clone would have
    silently reverted the fix. Same shape as the iOS-entitlements scar recorded further down this
    file: a change that lives only as remote dashboard/CLI state vanishes on the next deploy and
    the diff looks innocent. **When a fix has a server-side half, commit the source in the SAME
    commit as the client half** — and when auditing one, diff the repo copy against the deployed
    copy (`get_edge_function` via MCP) rather than assuming they match.
  * **`group-images` → the CLIENT: LOOK UP before the row-delete loop, DESTROY after it.** That
    bucket keys objects under `{groupId}/`, so the function cannot find them by prefix; the paths
    exist only in `group_posts.image_url`, and the loop is about to delete those rows.
    **★ THE FIRST VERSION OF THIS SHIPPED WITH THE ORDER INVERTED, AND THE COMMIT MESSAGE DEFENDED
    IT WITH REASONING THAT WAS SIMPLY WRONG** ("one line later and the files are unreachable
    forever" — untrue: the GET already materialises the paths into a JS array, so only the LOOKUP
    is order-constrained, never the deletion). It deleted objects and then deleted rows, which is
    the exact shape **"DESTROY THE ROW FIRST, THE OBJECT SECOND — AND ONLY IF THE ROW ACTUALLY
    DIED"** was written against, with a worked counterexample already in this file 6,000 lines away
    in the undo-finish cascade. Failure it would have caused: the `group_posts` DELETE times out
    (20s, and this flow makes 14 sequential calls) → every OTHER member of that group is left
    staring at a permanently broken image the poster can never repair, because their account is on
    its way out and their History is gone. Correct shape now: collect paths, run the loop, then
    delete objects gated on `groupPostsDeleted`. Found by cold-context audit, not by any test.
    **The authorization note here was ALSO wrong** and is worth correcting rather than deleting:
    the policy is `group-images: author or creator delete` =
    `owner = auth.uid() OR auth.uid() = groups.created_by` — **owner-or-creator, NOT membership**
    (`group_image_member_check` gates SELECT and INSERT only). It works today because the uploader
    owns the object, but a null-`owner` object deleted by a non-creator member 403s — and
    `deleteGroupImage` does a bare `fetch` with **no `res.ok` check**, so that failure is totally
    silent. Null owners demonstrably occur here: all 12 `post-images` objects have one.
  * **NOTHING IN THE BATTERY DRIVES ACCOUNT DELETION.** No `sim_*`/`pw_*` references
    `deleteAccount`, so "51 sims + 58 suites green" was true and VACUOUS for this change — the
    highest-stakes write in the app gained a new failure path under a green tick that could not
    have gone red. `pw_postimgdelete` §3 polices exactly this contract for the post-delete path and
    is the ready template if this is ever guarded.
**Verify orphanhood by scanning EVERY text/jsonb column**, not the two you remember — that is how
these five were confirmed. Backup: `orphan_image_backup_20260829`. Deleted via the documented
disposable-edge-function + `net.http_post` route (SQL deletes are refused by
`storage.protect_delete()`, correctly), then retired to a 410 stub. It should not be needed again.
**Front raises no longer credit Traps** (Mo's call, extending the flies→Shoulders reasoning): all
three variants are shoulder ISOLATION, so the trap involvement is postural rather than a working
half-set. Lateral raises KEEP their Traps credit — upper-trap contribution to scapular upward
rotation through abduction is real, if debated. **Squat/leg-press → Hamstrings & Calves was raised
and deliberately LEFT** (Mo's call): genuinely contested in the literature, unlike the isolation
cases.

## ★ The doomed-group image sweep couldn't delete what it existed for, and my fix for that made it worse (Aug 29)
Two rounds on the same twelve lines, and the second is the more useful lesson.
**★ ROW-FIRST WAS THE WRONG RULE HERE, AND AUTHORIZATION IS WHY.** The client-side created-group
pass deleted the `groups` row and THEN the `{groupId}/` objects, applying the house row-first rule.
But the storage policy is `owner = auth.uid() OR auth.uid() = (select created_by from groups where
id = <folder>)` — **once the row is deleted that subquery returns NULL**, the creator branch
evaluates to NULL, and the caller can no longer delete any object they do not personally own. That
is exactly the other-members' photos the pass was written to reach. Proven in a rolled-back probe:
predicate `true` with the row alive, `null` after. And `deleteGroupImage` is a bare `fetch` with no
`res.ok` check, so it failed **silently**; the battery could not see it either, because
`pw_deleteaccount`'s stub fulfils every storage DELETE with 204 (the a-stub-that-accepts-anything
class). Objects go FIRST for a group that is guaranteed to die — which is what CLAUDE.md already
said, and what the edge-function version did before it moved client-side. **Row-first exists so a
FAILED row delete cannot strand a LIVE post with a dead image; it does not apply where the row is
certain to die.** Two rules, two cases; check which one you are in.
**★★ AND THE "FIX" FOR THE ADJACENT FINDING TRADED A DETECTABLE PROBLEM FOR AN IRREVERSIBLE ONE.**
The same audit noted the client's "sole member" test ignores whether the other members still EXIST,
while the trigger requires a LIVE heir — so the two disagree for a group whose only other member is
a stale uuid. True, and I "fixed" it by resolving liveness first. **That was worse, and the battery
caught it**: a liveness lookup that fails, times out, or simply returns `[]` is indistinguishable
from "everyone else is dead", so uncertainty routed straight into the destructive branch —
`pw_deleteaccount` 5c went red with "a group was deleted on the hand-over path". Reverted. The
asymmetry is the whole argument and is worth stating as a rule: **skip when you should delete costs
an orphaned file — detectable by the sweep, recoverable, harms nobody's content; delete when you
should skip destroys a group and every member's posts, irreversibly, for people who did not ask.
Uncertainty must resolve toward preserving data.** A disagreement biased the safe way is not a bug
to close.
**Also fixed from that audit:** the transfer branch now drops OTHER stale ids too, not just the
leaver (`array_agg` filtered on `exists profiles`, verified in a rolled-back probe), so
"member_ids contains only live profiles" is an invariant rather than usually-true; the group card
in `GroupDetail` still used the filled `PRTag` per exercise after the feed card moved to the gold
trophy — two answers to "how does a per-exercise PR look", the N-copies-drift class in icon form,
and that card has no header badge at all so it was pure repetition; the now-unused `PRTag` import
went with it; and the doomed-group DELETE is checked by ROW COUNT rather than the absence of a
throw. Verified clean by the same audit and worth not re-litigating: the trigger survived every
probed hole (NULL member_ids, duplicate leaver, all-other-members-dead, claims restore byte-identical),
the client IS authorized for both halves, and the nav `accentInk` choice was load-bearing —
`accent` measures 2.88–2.99:1 composited over the light pill, under the 3:1 floor.

## The live workout name is editable (Aug 29, 2026)
Mo: "now when doing a quick workout we can change the name?" It was stamped once at start
(`day?.name || "Quick Workout"`) with no way to change it, so every Quick Start shipped a post
whose headline was a placeholder — which is what he had spotted on the feed card. It is an input in
the live header now, styled as the text it replaces so the header does not grow a form.
**`dayName` is an IDENTITY key, not only a label**, which is the thing to know before touching it:
`finishWorkout` matches "volume vs the last time this session was trained" on it, and it is the
FALLBACK for relinking a session to its program day (the primary link is `dayId`, untouched by a
rename). So renaming a Quick Workout correctly stops it matching future unnamed Quick Workouts —
those genuinely are different workouts — while a renamed program day still resolves by id. Blank
cannot persist (an empty headline is worse than a generic one); it falls back on blur.
**★ AN `<input>`'s VALUE IS NOT IN `textContent`, AND TWO SUITES DETECTED THE WORKOUT SCREEN BY
FINDING THE NAME IN `innerText`.** `pw_workoutexit` and `pw_hideheader` both went red the moment
the name became editable — the invariant they protect was still true, their reach was not. Same
class as `pw_bbsheet` asserting `overflowY` on a panel that no longer owns the scroll: fix the
reach, keep the invariant. Both read the field's value now, falling back to text. Sim:
`pw_workoutrename`, which asserts the EFFECT — it types a name, finishes, and checks what actually
reached the server and localStorage, not merely that the field accepted input. Red-proofed against
static text, and made to FAIL CLEANLY rather than throw a TimeoutError on the first `.fill()`: a
red-proof should say what is missing, not stack-trace.

## The feed card declutter (Aug 29, 2026) — from a screenshot, and the numbers were never wrong
Mo: "I feel like we can do a lot better design wise", plus three specifics. **Every number on that
card was already correct** — what was wrong was how LOUD each one was, which is a class no existing
check could see.
- **★ THE PR BADGE APPEARED FOUR TIMES IN ONE CARD** (once by the username, once per PR exercise).
  The loudest element in the card, repeated, which is how a signal stops being one — the same
  failure as the Body Battery sheet's six lime numbers and the day rainbow. ONE filled `PRTag` in
  the header now says "this session had a PR"; per-exercise PRs are a quiet gold trophy, which
  still says WHICH lift. Same answer the Day Preview redesign reached (badge → gold + trophy).
  **★ THE FIRST CUT USED A 🏆 EMOJI AND THAT WAS WRONG TWICE OVER.** Mo: "I don't like the trophy,
  we need something more classy, fitting, premium." He was right on taste — an emoji is a
  full-colour bitmap that renders differently on every platform and cannot take the theme's gold —
  but the stronger argument is that **the app ALREADY HAS a PR marker**: `Icon name="trophy"` in
  `C.gold`, used in three other places (exercise picker, program day row, PR tile). Inventing a
  second visual vocabulary for the same fact is the duplicated-map problem in icon form. **Before
  adding an icon, grep for the one this app already uses for that meaning.** The wrapper carries
  the accessible name (`role="img" aria-label="Personal record"`) because `Icon` renders a bare
  `<svg>`, and it carries `data-pr-marker` because an SVG contributes NO textContent — the guard's
  original `/🏆/` text assertion would have silently gone false and read as "the marker vanished".
- **The share code was a full-width bordered panel** — the visually heaviest element in the card
  carrying its least important information. **Measured on live data: 43 of Mo's 80 posts contain a
  code and NOBODY else's do**, so it was in practice a permanent advertisement across half of one
  person's feed presence. It is an inline chip on the caption line now. It was never owner-gated —
  the chip renders on any caption containing a code; the reason Mo only ever saw it on his own
  posts is that he is the only person who has ever shared one. Moving it to the Workout tab was
  considered and rejected: that tab ALREADY has manual code entry, so "moving" it there is just
  deleting the discovery path.
  **★ AND IT MOVED AGAIN, TO THE ACTION ROW (Mo, same day): "can we move it all the way to the
  right? Maybe even same line as share/kudos/comment icons."** Right on both counts, and the
  reasoning generalises past this chip: the kudos/comment/share row is the card's ACTION strip,
  importing IS an action, and the right half of that row was dead space — so the chip found a row
  that already means what it means, instead of interrupting a sentence. Pinned with
  `marginLeft:"auto"` rather than `justifyContent:"space-between"` on the parent, so the three
  icons keep their tight `gap:4` grouping on the left instead of spreading across the card; and
  `maxWidth:"62%"` + ellipsis so a long code can never push the icons off. **The caption gate had
  to come back with it**: it was `(displayCaption || postCode)` while the chip lived inside the
  caption line, and leaving it that way would render a username with an empty sentence after it on
  a caption-less coded post. **When you move a child out of a conditional block, re-read the
  condition — it was written for the child that left.**
- **HR avg/peak now ALIGN.** They were already stacked, but the ♥ prefixed only the first line, so
  the digits started 8.4px apart. The glyph is its own column now, and `tabular-nums` keeps the
  numbers aligned when the digit counts differ (99 vs 111).
- TIME/VOL 14 → 12px. HR stays RED and stays its size (Mo's call).
- **The live workout's NEXT UP list is indented 14px** (Mo, from the same screenshot: "about 2
  spaces to the right"). The padding goes on `FlatRow`'s own div — which is also where the
  `borderTop` lives — so the hairline divider still spans the full list width while the content
  steps in. A `marginLeft` would have pulled the divider in with it, which reads as a narrower
  list rather than an indented item. Measured after: label at x=14, exercise name at x=28.
- **The ACTIVE NAV TAB is coloured instead of glowing.** Mo asked about a glow border on the nav;
  declined, and the reasoning is the house rule: a permanent glow on permanent chrome teaches the
  reader nothing and competes with the volt reserved for PRs, progress and the muscle map. But the
  active tab really was weak — distinguished ONLY by opacity (1 vs 0.45), same colour, same weight.
  Colouring it is EARNED colour: it tells you where you are. **`accentInk`, not `accent`** — on the
  light theme the translucent pill composites to a near-white surface where `accent` measures
  **2.71:1**, under the 3:1 floor for a graphical object; `accentInk` is 6.20:1 there and is simply
  `accent` on dark (10.78:1).
**★ AND THE GUARD FOR THIS TOOK THREE ATTEMPTS, EACH VACUOUS IN A DIFFERENT WAY — worth reading
before writing any layout assertion.** (1) The alignment check used a regex the OLD markup could
not match, so the red-proof reported `dx = null`: that proves the SELECTOR broke, not that the
pixels are wrong, and those are completely different findings. (2) Rewritten to compare the two
`<div>` left edges — which ALWAYS align, because they are block siblings; what was misaligned was
the GLYPHS inside them. It now measures a `Range` over just the numeral characters, which is what
the eye actually sees. (3) The PR check asserted "at most one filled chip per row" scoped to an
exercise row — a row holding exactly one restored chip satisfies that, so it passed on the very
build it was written to fail. It asserts ZERO filled chips plus a trophy in the row now. Final
red-proof reports real numbers: **8.4375px** of misalignment and **1 filled chip, trophy absent**.
A conditional check that skips now PRINTS `SKIP` — one that quietly never runs is worth nothing.

## Share on a feed post sends it to people you follow (Aug 30, 2026)
Mo: "When clicking on share under a feed post, that should share with friends or groups." He asked
about the interaction; the button was also **broken**, which is the stronger reason it changed.
- **★ NEVER BUILD A SHARE LINK FROM `window.location` — INSIDE THE NATIVE SHELL IT IS NOT A URL
  ANYONE ELSE CAN OPEN.** There is no `server.url` in `capacitor.config.json`, so iOS loads the
  bundle from its own scheme and `window.location.origin` is `capacitor://localhost`. **BOTH**
  share buttons were built that way — the feed post sent `window.location.href`, the profile sent
  `${window.location.origin}/u/<id>` — so every link either produced was a dead scheme the moment
  it left the phone. The web build is correct, which is exactly why it survived: it is right in
  every environment the battery can run in, and the red-proof of the new suite shows the old code
  copying `capacitor://localhost/` to the clipboard. `shareOrigin()` is the one answer (it mirrors
  `API_BASE`, which had already solved this for API calls); the profile link goes through it too.
- **THE SHARE IS A LINK, NOT A COPY — and that is the whole privacy design.** Republishing someone
  else's workout card into a DM would hand their training to people the poster never approved,
  walking straight past the follow-approval model. A link carries no content, so the recipient
  still has to pass the ORIGINAL poster's RLS; if they can't they see "This post isn't available"
  and nothing has leaked. No new policy, no new column, no new RLS. `pw_sharepost` 3f asserts the
  message body does NOT contain the workout's numbers, so if that ever changes the suite says so.
- **Recipients are people you FOLLOW and groups you're in**, plus a **Copy link / Share via…** row
  under the picker for sending outside the app (Mo asked for both in a follow-up). A group share
  is a plain `type:"text"` group_post carrying the same link — never a copy of the card, for the
  same reason the DM isn't one. It deliberately sets **no `client_id`**: that column dedups a
  workout re-shared to a group, so borrowing it would both mean the wrong thing and make a second,
  intentional share silently overwrite the first.
- **`SharedPostLink` is the ONE renderer for "text that may carry a shared-post link".** The chat
  bubble and the group feed both show shared posts; writing the markup twice would have been the
  N-copies-drift class on day one. It takes `ink`/`tile` so each surface paints it correctly (a
  chat bubble sits on `C.primary` when it's mine, a group post sits on a card) and returns the
  plain text unchanged when there is no link, so an ordinary caption is untouched.
- **A mixed recipient list has no good noun, so the toast dropped it.** "Sent to 1 chat" reads
  badly for a person and "1 person" is wrong for a group — it is a bare **"Sent"** for the single
  case and `Sent to N` for several. Caught by the suite's stale assertion, then by reading it
  aloud, which is the standing rule for any two lines that form a sentence together.
- **`Icon name="link"` was ADDED rather than borrowing `package`.** The house rule is to reuse the
  glyph this app already uses for a meaning; there was none for copy/link, and a box icon labelled
  "Copy link" is the duplicated-map problem in reverse — the right fix is a new case, not a
  near-miss.
- **A post link rides the already-claimed `/p/` path, and that was not a style choice.** iOS caches
  the AASA at INSTALL time, so a NEW universal-link path cannot reach a build already on a phone.
  `/p/` was claimed and routed to share CODES; a post id is a uuid and a code is `IGNITE-`/`WO-`,
  so they are told apart by SHAPE (`POST_ID_RE`). The web half needed a `vercel.json` rewrite plus
  a boot-time read of `location.pathname`, since `/p/*` had never actually been a web URL.
- **`normalizePostRow` is now the ONE server-row-to-client-post mapping.** `loadFeed` owned it
  inline; the single-post fetch would have been the second copy — the volume-maths story again.
- **★ AN EFFECT THAT `setState`s ITS OWN DEPENDENCY CANCELS EVERYTHING AFTER THAT LINE.** The post
  fetch set `postView.post` and then, in the same async continuation, looked up an author the
  client had never loaded. Changing `post` changed the effect's deps, React ran the CLEANUP,
  `cancelled` flipped true, and the merge was skipped **every single time** — every post opened
  from a DM showed no name and no avatar, silently. Split into its own effect keyed on
  `postView?.post?.userId`. Found by driving the screen; nothing about the code reads as wrong.
- **★ AND THE ONE THAT MATTERED MOST: `chatPeerId` EARLY-RETURNS, SO AN OVERLAY IN THE MAIN RETURN
  DOES NOT EXIST INSIDE A CHAT.** The post view set its state and rendered nothing, so tapping a
  shared post in a DM — the single place shared posts arrive — did exactly nothing. The hooks were
  fine (they sit above the early return, per the standing rule); it is the JSX that never ran.
  `renderPostOverlay()` is a hoisted function called by BOTH return paths. **When adding an
  overlay, check every `return` in `AppInner`, not just the last one** — and reach it the way a
  user does, because a direct `window.dispatchEvent` from the top-level screen passes on the
  broken build.
- **★ A `useEffect` DEP ARRAY IS EVALUATED DURING RENDER, SO IT CANNOT SIT ABOVE ITS OWN
  `useState`.** The first cut put the effects ~25 lines above `const [postView, setPostView]` and
  the whole app hit the error boundary with `Cannot access 'postView' before initialization`. The
  minified name (`ge`) said nothing; `npx vite build --minify false` gave the real one in one run.
  Worth reaching for immediately on any TDZ error.
- **Suite: `pw_sharepost`** (21 checks). It asserts the WRITE, not the toast — a local-only send is
  this app's dominant bug class — and its two absence checks ("a follower I don't follow back is
  absent") are gated on the sheet actually being open, because otherwise they pass on the very
  build the suite exists to fail. Red-proofed at 13 failures, failing CLEANLY rather than
  stack-tracing on the first missing locator. Fixture note: `loadUserData` rebuilds the social
  graph from `follows` and replaces `store.users` wholesale, so seeding `following` into
  localStorage alone loses it on the first foreground — seed through the STUB.

## ★ The "hosts missing from the early returns" TODO was WRONG — measured, then closed (Aug 30)
Mo: "Do the 'Still open, pre-existing'." I had written that the seven remaining `AppInner` early
returns mount none of ToastHost/ConfirmHost/ReportHost/SharePostHost, "so a toast fired from the
auth or onboarding screens has nowhere to land". **Instrumenting all four setters to record every
call plus whether a host was mounted, and driving the screens, says otherwise:**
- **The auth/signup screen and the guest auth-prompt fire NOTHING** — 0 calls of any kind.
  `src/lazy/AuthScreen.jsx` and `Onboarding.jsx` do not import `toast` at all, and neither
  `handleAuth` nor the onboarding `onComplete` calls it.
- **Exactly ONE call fires with no host mounted**: `loadUserData`'s "Couldn't load your data —
  check connection" during `!dbReady`. It is **QUEUED** — `toast()` pushes to `_toastQueue`
  unconditionally and `ToastHost` seeds `useState(() => _toastQueue[0])` on mount — and was
  verified VISIBLE on screen. That queue is precisely why it exists.
**So there is no live bug, and mounting hosts on the loading screen would be machinery for
nothing.** What was actually shipped is the small true thing: `confirmAction`, `reportContent` and
`sharePostTo` have NO queue and drop on the floor, so they now `devWarn` instead of vanishing.
**★ AND MY FIRST MEASUREMENT SAID THE OPPOSITE, BECAUSE A TOAST AUTO-DISMISSES.** One sample at
the end of the load window reported the toast never visible; polling the whole window found it.
**A single sample cannot tell "never shown" from "shown and gone"** — the same shape as every
other probe bug in this file, and it would have justified a fix for a bug that does not exist.
Also worth recording: the first run's auth-screen case never reached the sign-in FORM (it sat on
the marketing/welcome screen) and reported a confident 0. Check the probe arrived before believing
a zero — a screen you did not reach fires nothing by definition.
**★ AND THE PUBLISH AFTER IT HIT THE DOCUMENTED `cd` TRAP, WHICH IS WHY THAT RULE IS LOAD-BEARING.**
A chained `cd <scratch>/er6 && … && npm run build` left the shell in the scratch dir: the build
failed there, the zip was made from a STALE `dist`, and the resulting bundle carried
`stub.supabase.co` — the one failure mode that breaks sign-in for every user. The same chain had
already deleted the previous zip and its `sed` on `api/app-update.js` silently missed (wrong cwd),
so `LATEST_VERSION` briefly pointed at a bundle that no longer existed. Nothing was pushed. Recovery
was: delete the stub zip, rebuild from the repo root with absolute paths only, re-verify
`grep supabase.co` on `dist/`, re-zip, and re-verify by unzipping the FINAL artifact rather than
trusting the build log. **Never chain `cd` in a publish step; and verify the zip you are about to
ship, not the dist you think you built.**

## ★★ THEMES ARE PLURAL — phases 1 and 2 (Aug 30)
Mo, for people who don't like the lime. Two phases: make the system take N themes, then ship a
third palette that is genuinely liveable rather than a novelty.
**Phase 1 — the plumbing, and the crash nobody had to worry about before.** `THEMES[store.theme]`
was safe while the only two values came from a two-option toggle. The moment a theme can be ADDED
— or REMOVED in a later release while a phone still has it saved, or synced down from
`profiles.theme` — an unknown key resolves to `undefined` and the very next `C.bg` throws at the
top of the component: a boot crash on every launch, the PROGRAM_TEMPLATES shape. **`themeOf(key)`
is now the only way to read a palette** and falls back to the default; `themeIdOf(key)` normalises
the id so an unknown stored value cannot render a picker with nothing selected. `THEME_META` is
the registry, and `isDark` is read off the palette itself so a theme cannot disagree with its own
listing. Verified: `profiles.theme` is plain `text` with no CHECK constraint, so a new id persists
(checked, not assumed — a constraint would have failed silently through `queueWrite`).
**The picker is a LIST, not a segmented control.** Two pills fit on a line; four labels do not, and
shrinking the text to fit is how a control becomes unreadable. Each row shows the theme's name, a
one-line description and a swatch of ITS OWN bg/surface/accent — the point is previewing a palette
you are not currently looking at. Rows carry `data-theme-option` because **matching on label text
is exactly what broke `pw_switch`**: its `/^Light$/` found nothing once the row read
"LightWarm off-white canvas", so it clicked nothing and the check blamed the app for not
repainting. A stable hook beats text; both suites use it now.
**Phase 2 — `midnight`.** A cool blue dark palette. The only thing that had to change is the
ACCENT (volt is what is being objected to); everything else copies the dark theme's structure,
which was already measured. **What a palette may NOT own: `red` / `green` / `gold`.** They are
semantic — the body map's ramp interpolates them, PRs are gold, errors are red — so recolouring
them would change what the app MEANS. A theme owns its accent, not the vocabulary. Every pair was
measured before shipping: accent-as-fill with its ink 7.75:1, accent-as-text on its own tint
5.70:1, overlayEdge 3.40:1 against this theme's scrim, and the tightest text token (`muted`)
4.76:1 on surface.
**`sim_a11y` now sweeps EVERY registered theme**, reading the ids out of `THEME_META` — so adding
a palette automatically extends the check and one that fails contrast cannot ship green. (The id
scan had to be scoped to THEME_META's own block: an unscoped `{id:…,label:…}` match also picked up
report reasons, set types and tab names, and found 24 "themes" on the first run.)
**★ AND THE NEW THEME IMMEDIATELY EXPOSED A HARDCODED LEAK, WHICH IS THE POINT OF HAVING ONE.**
`GROUP_COLOR.Legs` was `#c8f135` — the dark theme's accent, baked in for every theme. Two bugs in
one literal: it collided with the accent's reserved meaning on the theme it came from, and it
painted a LIME bar on the palette whose entire purpose is that there is no lime. Found by
rendering Midnight and looking, not by reading. Now violet `#8b5cf6`, the widest open hue gap and
the only candidate measured to clear 3:1 on all three surfaces. These are CATEGORICAL colours
(they encode muscle group, which is earned) so five distinct hues is right — what was wrong was
one of them being the accent.
**Known and deliberately NOT fixed, for the next theme pass:** the other four `GROUP_COLOR` hues
are calibrated for dark and measure 1.8-2.8:1 on the light theme's white card (they are labelled
bars, not colour-only, so this is polish); the strength-level ladder's `Advanced` is also the volt
accent, but it sits in an ordered green→lime→orange→gold ramp where that position is defensible;
and `emptyMuscleCol` / the silhouette's `bodyCol` are keyed on `isDark` rather than the palette, so
they are neutral greys on a blue theme rather than tuned to it. Sim: `pw_themes` (unknown key does
not crash — red-proofed to the error boundary; every registered theme has a row; picking one
repaints AND writes to the server, since a local-only setStore is this app's dominant bug class).

## ★★ Themes phase 3: Arctic, Halloween, and a theme that brings ORNAMENTS (Aug 30)
Mo, after living with Midnight: *"we don't really have much that's a different color"*, plus a
white-and-blue theme like Strong's, a properly halloweeny Halloween, and a picker that opens and
closes instead of sitting open.
**★ "NOT MUCH IS A DIFFERENT COLOUR" IS AN ARCHITECTURAL FACT, NOT A FAULT IN ANY ONE PALETTE, AND
THE ONLY LEVER A THEME HAS IS ITS NEUTRALS.** The accent is deliberately reserved for things you
EARNED — PRs, progress, the muscle map, the streak (the whole point of the lime pass) — so on every
theme the other ~95% of the app is neutral by construction, and `red`/`green`/`gold` are semantic
and not a palette's to own. That leaves exactly one place a theme can add colour without changing
what anything MEANS: **tint the canvas, the borders, the dividers and the dim text toward the
accent's hue instead of leaving them grey.** Midnight does this faintly (`#0a0c12` is a blue-black
rather than `#0b0b0e`); **Arctic** does it properly — cool blue-white canvas `#eef3fb`, blue-grey
borders and dividers, `sub`/`muted` carrying the hue — and it is why it reads as a *blue app* while
Midnight reads as a dark app with a blue accent. Nothing new had to be wired for that: same 23
tokens, chosen differently. The alternative Mo might expect (a fully blue nav bar / chrome, like
Strong) is a STRUCTURAL change — new tokens plus call sites across the shell — and was deliberately
not taken with a submission pending; raise it as its own piece of work if he wants it.
Arctic's four semantic colours are a hair darker than the light theme's because this canvas is
deeper than the warm off-white one — same reasoning as light darkening them from dark's, and they
still mean the same things. Measured: text 14.6:1, sub 4.84:1, muted 4.69:1, semantics 4.86-5.06:1
against bg, white-on-accent 5.28:1, accentInk on its own tint 6.09:1.
**★ HALLOWEEN IS THE FIRST THEME THAT IS MORE THAN A PALETTE, SO `THEME_META` GAINED A `decor`
FIELD.** `ThemeDecor` reads it and renders cobwebs, dangling spiders and drifting ghosts. Five
constraints hold it, and each is a documented trap in this file rather than a preference:
`createPortal` to `document.body` (a `position:fixed` child inside the tab-swipe track resolves
against the TRACK the moment it takes a transform — the rest-timer bug); `pointerEvents:"none"`
plus `aria-hidden` (decoration must never eat a tap on a screen where the swipe already refuses to
start over 61% of the surface); **zIndex 150** — above every navigation-level overlay (nav 50,
profile 60, chat 65, post 70) so it is visible, below every sheet and modal (300+) so opening one
puts the ornaments BEHIND it instead of over what you are reading; transform/opacity only with a
`prefers-reduced-motion` escape (this layer is live on every screen, so an animated layout property
would repaint the whole app forever); and the placements are randomised **once** in a `useMemo`
with no deps — randomising per render makes the ghosts teleport on every state change, which in
this app is many times a second.
**★ AND THE PLACEMENT HAD TO BE MEASURED, BECAUSE MY READ OF THE FIRST SCREENSHOT WAS WRONG IN BOTH
DIRECTIONS.** Looking at it I concluded the corner webs were overflowing halfway across the screen;
`getBoundingClientRect` on the real layer said both are exactly 96×96 at the corners and always
were — what I had "seen" was the left web, the right web and two spider threads read as one long
line. The defect the same measurement DID find is the one I had not flagged: a 46-96px thread
parks the spider body precisely on the Workout/Exercises/History tab row, so both spiders sat on
top of the labels. Threads are 96-200px and the spiders hang in the outer 5-12% / 87-94% margins
now, where cards have padding and the header does not. Web ink also dropped to 0.34 alpha so the
wordmark wins; the spider keeps 0.5 because it is the punchline. **Screenshot, then measure the
thing you think you saw — a rendered image is evidence, your reading of it is a claim.**
Note `orange` and `accent` sit close together on Halloween: deliberate, not an oversight —
`C.orange`'s only real job in this app is the kudos FLAME, and a pumpkin-orange flame on the
Halloween theme reads correctly rather than colliding.
**The Appearance picker is a DISCLOSURE and starts closed.** Five themes is five rows plus five
swatches permanently at the top of Settings, pushing every other preference below the fold for a
control most people touch once. The collapsed row still NAMES the theme you are on, so collapsing
it does not hide the one fact the control exists to report, and one effect keyed on `showSettings`
resets it on every close path (Done, backdrop, drag-to-dismiss) instead of three handlers that can
drift. **The rows are CONDITIONALLY RENDERED, not `display:none`** — a hidden-but-present row is
still clickable by `el.click()` in a suite, which would let every picker check pass against a build
where the disclosure never opens. Absent from the DOM is the only version a probe cannot cheat, and
`pw_themes` 2b asserts the closed state FIRST for exactly that reason.
Sims: `pw_themes` grew section 4 (the decor layer is portaled to body, pointer-transparent,
`70 < z < 300`, aria-hidden, draws ≥5 ornaments, a tap at the screen centre reaches the app, and an
undecorated theme renders NO layer at all) and 2b-2f (starts collapsed, the row is a disclosure, it
names the current theme, opening it reveals all five). `pw_switch`'s `[race]` section had to open
the disclosure before it could click a theme — the documented "fix the reach, keep the invariant"
repair, third time on this picker. **Red-proofed individually, and one attempt failed as a
red-proof and had to be redone**: flipping `useState(false)` to `true` still passed, because the
reset effect fires on mount and forces it closed again — the mutation was neutralised by unrelated
correct code. Removing the `themeOpen &&` conditional entirely is what actually goes red. *A
red-proof that stays green proves the MUTATION was wrong at least as often as it proves the check
is worthless; find a mutation that reaches the behaviour before concluding either.*
**Skills for design: there is nothing new to install** — `SuggestSkills` returned zero results, and
`/impeccable` (already vendored in `.claude/skills/`) is the design pack. Its `npx impeccable
detect` is the half that has earned its keep; its generic rules lose to this file.
**Phase 4 candidates, NOT started:** the other four `GROUP_COLOR` hues measure 1.8-2.8:1 on the
light themes; the strength ladder's `Advanced` is still the volt accent literally; `emptyMuscleCol`
and the silhouette's `bodyCol` key on `isDark` rather than the palette, so they are neutral greys
on Arctic/Halloween rather than tuned to them.

## ★★ STUCK SWIPE STATE, AND TRAINING LOAD BECAME A CALENDAR WEEK (Dec 16 2026)
- **Set rows stuck green or red (Mo, from a screenshot).** Two causes, both in `SetRow`'s swipe.
  (1) The hint opacities are written straight to the DOM mid-drag, and the reset relied on
  `setSwipeDir(null)` making React rewrite them. The FIRST frame commits one direction, so the
  OTHER hint's committed opacity is 0 and resetting it to 0 is an `Object.is` no-op: start right,
  swing left, let go, and the red stays painted forever (it shows through a ticked row's
  translucent green). `resetSwipeVisual()` now writes the rest values directly. (2) There was no
  `onTouchCancel`, and iOS sends touchcancel, not touchend, on an app switch or a system gesture,
  so the row stayed shifted and tinted. Cancel resets without ticking or deleting, and
  `visibilitychange` to hidden cancels a drag in progress. Guard: `pw_stuckhint`, red-proofed at
  4 failures (old code: green opacity 1 and the row stuck at 55px).
  **The sweep that followed found the missing cancel in five more gestures**: StoryViewer (a
  half-finished drag could later act on stale state), InsightCards, the profile cover drag, the
  feed's own pull-to-refresh (stayed pulled down with the spinner showing) and AuthScreen's Start
  Tracking press (stayed at scale 0.98). Every gesture with an `onTouchEnd` should have an
  `onTouchCancel`, and a cancel must never COMMIT something the user cannot see coming: the
  ones that set or delete a value, tick a set or refresh snap back. Four older ones deliberately
  finish a NAVIGATION the finger had already carried past its threshold (EdgeSwipeBack, the tab
  swipe, the Sheet drag handle, SwipeToDismissRow, whose dismissal is undoable via "Show N hidden"). Check a new one by
  eye: the cancel sits on its own line beside `onTouchEnd`, so a one-line grep cannot pair them. SetRow's custom memo comparator was checked in the same pass: it
  compares every prop the row draws (it was the cause of the Dec 15 "Keep pushing" bug).
- **Training Load is "this week so far vs your usual week by today" (Mo, Dec 16).** **Today's weekday in past weeks counts only once you have trained today** (audit, same
  day): counting it in full made every training-day MORNING read "Behind your usual pace" (-33%
  for a Mon/Wed/Fri lifter at 07:00) and flip to "on pace" once the session was logged. Before
  today's session you are compared through yesterday. `sim_weeklyload` [morning], red-proofed;
  its old 15:00 sampling could never see a before-training morning. The rolling
  "last 7 days" dropped a workout every morning, so the number could FALL overnight on a rest day.
  Now Monday-Sunday (same week as the streak), compared against what your usual week had done by
  the same weekday. **`pct` is the gap as a share of a FULL usual week, never divided by the
  usual-by-now**: a usual Monday is a tenth of a week, so dividing by it made one ordinary Monday
  session read +323% "well ahead" (measured on Mo's data in the red-proof). On Sunday it equals the
  old week-vs-week comparison. On a normal week the card is ONE line ("On your usual pace · 13.0k
  lbs this week", `data-training-load-compact`); the full card appears only ahead of or behind
  pace. Guards: `sim_weeklyload` (this week never goes down between Mondays, the Monday trap,
  Sunday equivalence) and `pw_trainingload` (compact vs full, fixtures built relative to today).

## ★ WHITE GLYPHS ON C.primary, AND FROZEN BALLS OFF SCREEN (Dec 17 2026)
- **A tick or icon inside a `C.primary` fill must take `C.onPrimary`, never `"#fff"`.** C.primary
  is near-WHITE on every dark theme, so a white glyph there vanishes. Mo found two on Halloween from
  his phone (the insight card's trending-up icon, the share-to-groups checkbox tick); a sweep found
  two more (Discover's member-picker tick, onboarding's closing tick, which every dark-theme signup
  sees). `sim_accentbutton` only polices C.accent fills, so nothing could see these. Guard:
  `sim_primaryink` (strips comments first: the first draft flagged prose ABOUT this bug;
  red-proofed on the onboarding tick).
- **Reduce Motion froze each Quadball ball at a random point on its path**, sometimes off screen or
  mid-fade, so the theme could show only 2 of 5 (`pw_decorreduced` failed ~1 run in 3). Under
  Reduce Motion the snitch/bludger/quaffle delays are now drawn from the on-screen, fully opaque
  stretch of each keyframe (`phase()` in ThemeDecor's memo); with motion on nothing changes.

## ★ DONE SETS BLENDED IN ON QUADBALL; THE FINISH LIST AND PR LABELS (Dec 18 2026)
- **A done set row was a 5.5% green wash, ~1.1:1 in brightness on every theme.** It read only
  because the HUE shifted toward green; Quadball's canvas is already green, so done and undone rows
  matched (Mo, from his phone). `doneTint(C)` derives it per palette: the smallest mix of surface
  toward green that clears 1.25:1 luminance (border 1.8:1), plus `sub`/`muted` inks lifted to
  4.5:1 on that tint, because a darker tint pulled the row's small grey labels to 3.85:1 on light.
  SetRow re-themes `C` when the set is done. **Audit (Dec 19): the darker tint pulled the done-row CHIPS under AA** (Wt PR gold 3.4:1 on light, W/D/F tags 3.5-4.4 on most themes), because a chip paints on its own `stripe@0x18` fill, not the bare tint. `doneTint(C).chip(ink, stripe)` lifts chip inks against that composited fill (target 4.6, since the browser's alpha rounding read 4.49 at a 4.50 pick). Guard: `pw_donerow` measures the RENDERED row and chips on six themes (red-proofed at 25 failures, matching the audit's numbers); `sim_donetint` alone could not see it. Brightness, not hue, is the lever that works on any
  canvas. Guard: `sim_donetint` sweeps every registered theme (red-proofed: old wash fails 20).
- **The Explore PR badge was gold text on a see-through black chip** (Mo, Dec 19, Summer): built for photo tiles, it went grey on a light card and hid the gold at ~1:1. It is a SOLID `C.gold` fill now with ink picked by contrast (`inkOnFill`, DiscoverScreen). Guard: `pw_explorepr` renders it on every theme (red-proofed: the old chip fails on all of them).
- **The finish screen sliced "BEAT LAST TIME" to 4** with no "+N more" (Muse). It lists every
  improved lift now; the card height is content-driven. Guard: `pw_finishwins` (6 lifts; red-proofed
  at "listed 4"). The SHARE IMAGE still shows the top 3, deliberately: it is a highlight in fixed space.
- **The PR tiles say "Lifts PR'd"** (Friends Activity, Weekly Review): the number is different
  lifts that set a record, and "PRs" alone read as a trophy count (Muse saw 20 trophies over 12 lifts
  and could not reconcile it). Wrapped's frozen card keeps "PRS".

## ★★ SCENE BACKDROPS: Halloween, Fall and Summer paint a picture behind the app (Sep 29)
Mo, after a real-app mockup: "Add to the app." `THEME_BACKDROPS` maps a theme id to an SVG in
`src/assets/themebg/`, referenced via `new URL(…, import.meta.url)` (not `?url`, which esbuild cannot load and which broke every sim) so Vite emits each as its own hashed file: it is
downloaded only when that theme is active and adds nothing to the JS bundle.
**Measured before building, not assumed: exactly FIVE full-screen layers paint `C.bg`.** They are the
app root, the swipe frame and its three panels. Every tab body is already transparent. So the scene
goes on the ROOT (`center bottom / cover`) and those four layers use `shellPaint` ("transparent" when a
backdrop is active). Cards keep their own opaque surfaces, so no text sits on the picture.
**The live workout stays flat for free.** WorkoutTracker's `if (session)` root already paints
`C.bg` and covers the tab.
**The scene REPLACED the ground ornaments, and they were DELETED rather than gated.** The haunted
house (`HauntedCorner`, and the `house`/`tree` keys of `HW_ART`), the summer palm (`PalmCorner`,
`PALM_SCENE`, `PALM_GEO`) and Fall's skittering leaves (`GroundLeaf`, `seshd-skitter`) were all
removed. A ground behind a condition that is always true is dead UI. The palm geometry is baked
into `summer.svg`, and git history has the generator.
**Composition rule for any new scene:** plain sky across the top, interesting art in the bottom
third. The header, the tabs and your numbers live at the top, and the empty band above the nav is
where screens actually have room.
**Size:** the Fall scene came out of the mockup at 197 KB because 42 leaves each repeated their
full path data. Moving the unique leaves into `<defs>` and drawing them with `<use>` took it to
29 KB. Keep ~4 significant figures on `scale()` values: rounding 0.0936 to 0.09 visibly resized
every leaf. A pixel diff against the original is what caught that.
**Winter, Spring and Quadball have no licensed art yet.** Adding one is an SVG plus one line in
`THEME_BACKDROPS`. **Guard: `pw_themes` 4l/4l2-5 and 4k3.** These check:
- the scene URL actually loads (a missing hashed asset would 404 on device);
- the frame and all three panels are transparent;
- no retired ground ornament comes back;
- the live workout is painted by something other than the root;
- a theme without a scene keeps an opaque shell.
Red-proofed twice. Opaque panels fail 4l3 on all three themes. A transparent workout root fails
4l5 with `painter:"root"`.

## ★★ Quadball, and the mark whose identity IS a colour (Sep 8)
Mo: "make a Quidditch theme because my friends play real life quidditch/quadball." Named **Quadball**
— the sport renamed in 2022 and the older word is a live Warner Bros. trademark that would ship in a
store listing. Tenth theme, in the SEASONAL group, with the documented three-part decor shape:
`PitchHoops` fixed at the edge, drifting `Snitch`es, tumbling `Bludger`s.
**The accent was MEASURED, not picked.** Computing the hue of all nine existing accents found a
single 126-degree gap with its midpoint at 276 — amethyst. Everything else follows the Arctic rule:
the hue lives in ALL the neutrals (`#0a1310` pitch green-black canvas, green-grey borders and
dividers) so it reads as a themed app rather than a tinted background. Every contrast pair passed
`sim_a11y` on the first attempt.
**★ AND THE ONE REAL DEFECT WAS INVISIBLE TO EVERY GUARD AND OBVIOUS THE MOMENT IT WAS RENDERED.**
`ThemeMark` paints every glyph in the theme's accent (`THEME_MARKS[kind](C.accent)`), which is right
for every other seasonal **because that theme's accent IS its glyph's natural colour** — pumpkin
orange, ice, blossom pink, sienna. Quadball's accent was chosen for the hue gap, so the Golden
Snitch on Quick Start rendered `#c08cff` and read as a violet blob with ears. **Repainting it gold
is not the fix either**: that is `gold`, the PR colour, and a gold glyph on a card would read as a PR
marker — the exact collision the accent rules exist to prevent. So the MARK changed instead:
Quick Start wears a **broom**, whose identity is carried entirely by its SILHOUETTE and which
therefore survives being repainted. The snitch keeps its gold in the DECOR layer, which hardcodes
its own colours on purpose (`PitchHoops` uses brass three lines away). Quaffle and hoop were already
shape-carried and needed nothing.
**The general rule: before giving a theme a mark, ask whether the glyph's identity is its SHAPE or
its COLOUR. Only a shape-carried glyph can be painted in an arbitrary accent.** A colour-carried
one belongs in decor, or not at all.
**Nothing in the battery could see it** — `pw_themes` asserts the mark exists, is distinct per slot,
is pointer-transparent and is planted-or-not; the colour is correct by construction from its own
point of view. It was found by rendering the theme and LOOKING, which is now the third time in a row
that every real design finding came from a screenshot rather than a check.
**★ AND `pw_themes` HELD A STALE HARDCODED COPY OF `MARK_PLANT`.** Check 4m5 failed the hoop for
being planted when the geometry was correct — the guard's `PLANTED = ["palm","tree","fir","sprout"]`
list simply had not heard of it. It parses `MARK_PLANT` out of `src/App.jsx` now and throws loudly if
that block changes shape, per the `accentSlab` rule: a guard that hardcodes the value under test is
testing its copy. Its `SLOTS`/`ALL`/`wantDark` lists are still hand-maintained and are the next
thing to derive if a theme is ever added without them.
**Placement followed the two existing scars rather than re-deriving them**: the ambient band is
28-64% (measured clear of the tab row, which sits at a FIXED 47-87px — a percentage is the wrong
unit there), and `PitchHoops` is in `DecorBack` at zIndex 45 because it stands on the ground and
anything touching the bottom edge draws over the nav's buttons at 150. Verified by
`elementFromPoint`: 4 of 4 nav buttons resolve to themselves.

## ★★★ `env()` IS THE *OPTIMISTIC* CASE FOR A BOTTOM ORNAMENT, AND TWO SHIPPED BURIED (Sep 8)
Mo, from his phone: "Can't see the pumpkins on Halloween" and "make quadball hoops a higher." One
cause, and it INVERTS a rule already in this file. The recorded version is that `env()` = 0 in
Chromium is the PESSIMISTIC case for the tab row — a real inset pushes the row DOWN, away from the
decor pinned to the viewport. At the BOTTOM the same fact runs the other way: a real
`env(safe-area-inset-bottom)` of ~34pt is carried by the nav's padding, so **the pill RISES ~34px
while an ornament anchored at `bottom: N%` does not move at all.** The occluder climbs over the
thing it was only supposed to ground. Measured: with env()=0 the pill spans 8..58px above the
bottom; on device it spans 42..92. The pumpkins' faces sat at ~60 and the shortest hoop's ring top
at 44 — both fine in every screenshot here and both invisible in Mo's hand.
**★ ASK WHICH WAY A REAL INSET MOVES THE OCCLUDER BEFORE TRUSTING A CHROMIUM SCREENSHOT OF ANYTHING
ANCHORED TO THE BOTTOM.** Neither of these was a drawing problem and no amount of looking at the
render here would have found them.
**The two fixes are different shapes and both are the general answer for their case.** The pumpkins
moved INSIDE the nav pill — the NavSnow answer: the pill already carries `overflow:hidden` and
`borderRadius:26`, so drawing inside it clips to the rounded corners for free, inherits the bar's
shrink transform, and moves WITH the bar on every device, with no second copy of the nav's geometry
to drift. The hoops instead grew a TALLER BOX (132 -> 230) rather than being raised: raising the
element would have left the poles stopping in mid-air, where growing the box keeps them on the
ground and moves only the rings. All three ring tops now clear 92px.

## ★★ MO'S DEVICE REVIEW CUT THREE OF THE FIVE, AND THAT IS THE PROCESS WORKING (Sep 8)
"I don't see the crow so feel free to remove. Same with the boat." Also: remove the frost on the
side edges, lengthen a couple of icicles, and **"make all the moving objects in all themes about
50% more see through."** Three of five ornaments deleted one day after shipping — worth recording
rather than quietly tidying, because the ones that died are the ones that were only ever visible
in a frozen screenshot: **the crow and the boat both READ well standalone at 4x and are gone,
while the bee and the bat, which I was least sure of, survived.** A glyph rendering correctly is
not the same as an ornament being noticed on a moving screen full of content.
**★ THE SEE-THROUGH PASS IS ONE CONSTANT, `DECOR_MOVING`, AND THE PLACEMENT IS THE INTERESTING
PART.** Thirteen hardcoded rgba alphas is the duplicated-constant class, and the fourteenth
ornament would ship at full strength. It is applied as a `<g opacity>` INSIDE each ornament's svg,
never on the wrapper: most of these have a keyframe animating the WRAPPER's opacity (the fade in
and out at the ends of a crossing), so a static opacity there is simply overridden. The two that
already carried their own reduction (quaffle, bat) were folded into the constant rather than
stacked with it. STATIC ornaments are deliberately excluded — icicles, webs, palm, hoops, branch,
sun, grass, nav snow, nav pumpkins: Mo asked for the things that MOVE, and those are the ones that
cross copy.
**★★ AND THE LONGER ICICLES LANDED ON TWO TAB WORDS, BECAUSE AN INDEX IN THAT LIST SAYS NOTHING
ABOUT WHERE A SPIKE IS.** The spike list is a cumulative walk (a `[0,0]` entry is an 8px gap), so
"lengthen a couple" cannot be done by picking indices that look spread out. Computed the x of every
spike, then measured the tab words' real INK — **a `Range` over the text node, because the tab
BUTTON's box is a full third of the screen and overlaps everything**, which is exactly what the
first version of the check used and why it reported five bogus hits. Measured at 428px: Workout
x 47-96, Exercises 188-240, History 338-375, all y 55-69. The five long spikes now sit in the gaps
between those words. Note **`env()` = 0 is the PESSIMISTIC case here** — a real top inset pushes the
tab row DOWN while the decor layer stays pinned to the viewport — so clearing it in Chromium clears
it everywhere, the opposite of the bottom-anchored case one entry above.
**★ AND MY FIRST RED-PROOF OF THAT CHECK STAYED GREEN, WHICH WAS THE MUTATION BEING WRONG, NOT THE
CHECK.** Restoring the h=47 spike at x 188-201 puts its tip at y 47 and the word ink starts at
y 55 — genuinely no overlap, because my earlier x-only analysis had ignored the Y axis entirely.
Reaching the real failure needed a spike long enough to enter the text band AND at a word's x
(h=68), which fails naming `[188,201,68]`. **A red-proof that stays green proves the mutation was
wrong at least as often as it proves the check is worthless — find one that reaches the behaviour
before concluding either.**
Guards: `pw_themes` 4p (per theme, the count of `<g opacity>` wrappers matches the traveller count
and none exceeds 0.5 — a new traveller added without one changes the count) and 4q (no icicle ink
overlaps a tab word's ink, and some are genuinely long). 4p's first version scanned `.seshd-decor`
only and reported fall at 7 of 10: **its ground leaves live in the z45 sub-nav layer**, so both
layers have to be counted.

## ★★ THE FIVE ORNAMENTS FROM MO'S OWN LIST (Sep 8) — and each choice is an argument
Mo picked all five of the options offered, each phrased as "X or Y". Which half to build was decided
by the house rule — **it must be DIFFERENT from what that theme already does, not a second copy** —
and the rejected halves are recorded because the reasoning is the reusable part:
- **Winter -> frost creeping in from the SIDE edges.** Its existing fixed element (Icicles) hangs
  from the TOP, so a side element is a new axis rather than more of the same.
- **Fall -> a crow perched on the branch**, not rain: Fall already has two falling things and a
  third would read as one effect.
- **Spring -> bees**, not a perched bird — precisely because Fall was getting one, and two themes
  sharing an ornament idea is the "three screens, one empty-state template" tell in decor form. A
  bee differs from Spring's existing butterfly by MOTION (darting vs drifting), not just by glyph.
- **Summer -> a boat**, not heat shimmer: shimmer is a full-screen filter over the app's
  most-scrolled surface, i.e. a legibility and performance risk for an ornament.
- **Halloween -> a bat.** "Ghosts reacting to a PR" is a bigger and different build — it hooks the
  PR path and makes one theme change app BEHAVIOUR — worth doing deliberately, not in a decor batch.
**★ A DARK SILHOUETTE IS INVISIBLE ON A DARK CANVAS, AND THAT IS NOT AS OBVIOUS AS IT SOUNDS.** The
bat shipped near-black on the reasoning that a bat IS a dark silhouette — true against a night sky,
false here, because Halloween's canvas is the dark thing. Driven on screen it all but vanished. The
ghosts had already solved this by being LIGHTER than the ground they cross; the bat now matches
them. **Ask what the shape is silhouetted AGAINST, not what colour the thing is in life.**
**★ AND THE BOAT NEEDED A WAKE, BECAUSE THE APP HAS NO HORIZON.** Alone in an empty field it read as
a sticker sliding sideways. Two short ripples under the hull say "water" at 30px where an actual
horizon line would read as a divider across the whole screen.
**★ BUILD A SMALL GLYPH FROM PRIMITIVES, NOT FROM ONE HAND-AUTHORED PATH.** The crow's first draw was
a single long `c` chain and its TAIL came out as a fat drooping blob — rendered standalone at 4x it
read as a slug behind the bird. An ellipse body, a circle head and two triangles are each
independently adjustable, and at 30px a bird IS its silhouette. Same lesson as the palm, reached
from the other side: there the fix was a reference picture, here it was simpler primitives.
**★ AND THE FREEZE HARNESS LIED ABOUT THE BAT.** Travellers have 15-120s cycles, so they are
off-screen in almost every screenshot and "I can't see it" says nothing — the fix is to pin every
animation at 45% of its own duration and shoot. But that pins the WING animation too, catching the
bat mid-flap at `scaleX(0.55)`, which reads as a squashed blob. **Render a glyph STANDALONE and at
rest to judge its shape**; use the frozen screen only to judge placement.
Guard: `pw_themes` 4o/4o2 — each ornament selected by a `data-ornament` hook (a stable hook beats
size or animation-name), plus the crow's hard placement constraint (fully on screen, above the tab
row at 43, right of the wordmark). 4n moved with the pumpkins rather than being deleted: same
invariant, new reach. Red-proofed by removing all six at once — 7 failures naming each, with 4i for
every seasonal and the nav hit-test staying green.
**Two probe bugs of my own in that guard, both the documented kind:** it counted the nav's OWN
BUTTON ICONS as ornaments (`pill.querySelectorAll("svg")`) and so failed a pointer-transparency
assertion on controls that are correctly tappable; and it looked for a wordmark whose textContent is
exactly `"SESHD"` when the DOM holds `"Seshd"` and CSS uppercases it — reporting `wordRight: null`,
which reads exactly like the crow failing a placement rule it actually passes. **Match the text, not
its rendered casing, and scope a query to the thing you mean.**

## ★★ THE SECOND LICENSED REFERENCE WAS TRIED AND DOES NOT FIT — the stance, not the resolution
Mo supplied different art he is licensed for ("try this female body map instead"). Traced properly —
region-level fusing rather than shape-for-shape, `_body` = regions + (silhouette − regions) so the
verbatim property holds — and the answer is to KEEP THE DRAWN MAP. Two structural reasons, both
measured, neither fixable by tuning:
1. **THE ARMS ARE HELD AWAY FROM THE BODY, so at the mandated fit the figure is 185 units wide
   against a 158-unit box** — 18% too wide, with the wrists 84 units from centre. No offset fits
   185 into 158. The only ways out are shrinking the figure (breaks the non-negotiable
   shoulder->feet pin) or rotating the arms in, which is a redraw of the very thing the reference
   was supposed to supply.
2. **The arm muscles are 1.8-4.5 SOURCE PX**, so they needle at a light close radius and blob at a
   heavy one — swept at r=5/8/10 and the forearm tips never clear 50°. At r=10 each thigh is a
   single slab. The limbs come out as grey filler with small coloured commas.
**★ AND I MISREAD THE ART AT FIRST, WHICH IS THE REUSABLE WARNING: the PINK is the outline and the
inter-muscle separators; the BLACK shapes are the muscles.** Classifying it the intuitive way would
have traced the negative of the picture. The previous reference was drawn the opposite way round,
so its verdict did not transfer and had to be re-derived.
**What was NOT the problem, and is worth knowing before anyone tries a third reference:**
proportions. Measured as fractions of shoulder->feet, the art and the shipped drawn map agree
closely — waist:delt 0.649 vs 0.644, chest 0.307 vs 0.284, delt span 0.282 vs 0.251. **A new
reference is only worth tracing if it differs in something the drawn generator cannot already
express**, and stance is exactly the thing that then fails to fit the male's frame.
Candidate, generator and a four-panel comparison were produced and kept out of `src/`; the art is
NOT committed, same rule as the first reference (public repo, licensed for the app only).

## ★★★ NINE THEMES SHARED TWO CHROMES — `isDark` AS A PROXY, FOR THE FOURTH TIME (Sep 8)
Mo, with a screenshot: "Our themes don't differ much in color, we need to fix." Measured, that was
most of the reason and it was two hardcoded gradients. The **nav pill** and the **top bar** — the
only two elements visible on EVERY screen — were `C.isDark ? <one grey glass> : <one white glass>`,
so all five dark themes shared one chrome and all four light ones shared another, and a theme could
only ever change what sat BETWEEN them. **Two distinct top bars and two distinct nav pills across
nine themes; eight and eight now.**
This is the **`isDark`-as-proxy** class for the fourth recorded time (`accentFillInk`,
`ACCENT_ON_SLAB`, `GROUP_COLOR.Legs` were the first three): `isDark` answers "is the ink light?", it
never answers "what colour is this theme". Reach for it only when the question really is light-vs-
dark ink, and derive anything else from the palette.
**`chromeGlass(C)` is DERIVED, not ten hand-authored pairs** — the `bodyGreys` precedent — so a
theme that does not exist yet gets its own chrome free and there is no tenth pair to forget. Alphas
are byte-identical to the gradients they replace, so only the HUE moved and the glass keeps the
weight it shipped with.
**★ AND THE OBVIOUS DERIVATION WAS THE WRONG ONE, WHICH IS THE PART WORTH KEEPING.** On a light
theme the first cut mixed toward WHITE (`_mixHex(surf, "#ffffff", …)`) — and that washes the hue
straight back out: measured, all four light navs came back within ~7 channel points of each other,
i.e. numerically distinct and visibly identical, which is the same bug wearing a different number.
It mixes toward each palette's own **`border`** instead, the neutral that carries the most hue in
every palette. **A derivation is not automatically a fix; measure the spread it actually produces.**
**Four light themes also all declared `surface: "#ffffff"`** — spread ZERO on the largest painted
area on most screens — so the surface carries hue now too. **`sim_a11y` immediately caught the first
attempt**: spring's gold/red/orange landed at 4.47/4.50/4.48 against the 4.5 floor. Solved
numerically rather than by nudging until green — `#eef8e7` gave more channel spread (17) but a
4.51 minimum, and **a hairline margin is the documented failure mode**, so `#f0f9ea` (spread 15,
min 4.57) shipped instead.
**"Why the bubbles?" was a correct reading of the drawing.** Quadball's Bludger was a circle with a
FULL light rim plus a specular arc following that rim, which is precisely how you draw a soap
bubble; at 14-22px nothing else about it said iron. Redrawn with **no rim at all** (the rim was the
whole tell), weight shaded into the BOTTOM, and one small off-centre highlight instead of an arc.
**★ AND THE DECOR-OVER-COPY FIX FROM THE PREVIOUS ROUND HAD PROTECTED THE WRONG THING.** Its comment
protects the WORDMARK (x 54-119) and the **LOGO TILE (x 14-44) was never in the protected zone**, so
the ornaments simply moved onto the logo — measured, 4 branch shapes overlapping the logo at x 25-58,
with a blossom sitting on the "S". **The protected region was defined too narrowly; the offset was
not mis-tuned**, and a pure right shift could not fix it because the branch is 345px wide and would
have reached the chat icon. The left sub-branch that carried them is DELETED and its ornaments moved
right of the wordmark: **4 overlapping shapes -> 0**.
**★★ AND THE TWO NEW ORNAMENTS WERE ADDED BY NAMING A GAP, WHICH IS THE ONLY WAY TO ADD ONE.**
Mo: "I feel like we can add more decorations to our themes. What else can we add?" The house rule
already answers the second half — *name the thing a theme is MISSING that its siblings have* — and
applying it gave exactly two, not five. **Halloween had no GROUND anchor** (Fall skitters leaves
along the bottom, Spring grew grass for this reason, Summer plants the palm, Winter settles snow on
the nav) -> a three-pumpkin patch in `DecorBack`, at three sizes because *one object alone reads as
a sticker, several of different heights read as a place*. **Quadball's gap was inside itself**:
`PitchHoops` draws a goal on every screen and neither object in the air was the ball you score with
-> the Quaffle, separated from the Bludger by the two things that actually tell them apart in the
game (red leather vs iron, and a THROWN arc vs a flat wander) rather than by size. The four
undecorated themes are NOT a gap — they are the plain option, and decorating them would delete it.
**★ THE PUMPKINS ARE STATIC AND THEIR FACES ARE NOT.** Every other ground ornament here is still
(PalmCorner, PitchHoops, Icicles); GrassTuft moves because grass genuinely does, and rocking a heavy
ground object looks wrong. What IS animated is the FACE — a candle flicker, opacity only, each with
its own delay — because that is the one thing that makes a jack-o'-lantern read as lit rather than
as an orange blob.
**★ AND DRIVING IT FOUND THE ONE REAL DEFECT, WHICH NO STATIC READ WOULD HAVE: THE QUAFFLE SAT ON
THE COPY.** At full alpha it blotted out a word of "Pick a proven split and make it yours" — the one
thing this layer must never do. Its two siblings cross the same band and get away with it for
reasons it does not share: **the bludger's iron is within a few points of that theme's near-black
canvas, and the snitch is small and thin. A saturated RED SOLID DISC is the most copy-hostile shape
in the set**, so it is the one that pays, at 0.5 opacity on the SVG (not the wrapper — the wrapper's
opacity is driven by the keyframe's own fade). Guard: `pw_themes` 4n/4n2/4n3 — the pumpkins render
lit and below the nav, all four nav buttons still hit-test to themselves, and quadball puts three
balls on the pitch with the two discs **not the same colour**. Red-proofed at 2 failures with 4n2
(the control) staying green.

## ★★★ A CREDENTIAL SCANNER CAME FOR THE DEMO ACCOUNT, AND THE ROTATION HELD (Sep 11)
Mo: "Just got a reset your password email but I didn't request one." It was real, it was targeted,
and **it failed** — worth recording in full because the defence that worked was one Mo had already
done, and the diagnosis depended on knowing a piece of infrastructure that is easy to forget.
**The email was NOT for Mo's account.** It was for the App Review demo login, and he received it
because `getseshd.app` runs an ImprovMX **catch-all** that forwards every address at the domain to
his Gmail. *Before treating a reset mail as an attack on the named recipient, check whether a
catch-all is putting somebody else's mail in that inbox.*
**The auth log is unambiguous — one datacenter IP (139.178.129.17, Packet/Equinix), 32 seconds:**
`05:30:08 /token 400` · `05:30:24 /token 400` · `05:30:26 /token 400` · `05:30:40 /recover 200`.
Three password guesses, then a fallback to the reset path. Nothing else from that IP in the whole
24h window; no `/verify`, no `/user`, no new session, and the account's `last_sign_in_at` never
moved off Sep 5. **The link was never opened.**
**★ WHAT IT WAS: THE PUBLIC-REPO LEAK, ARRIVING ~10 DAYS LATE.** The demo password sat in this
repo's git history; scrubbing the working tree on Sep 1 does nothing about history, which is
permanent and public. A scanner found the OLD password, tried it, and **it failed because Mo
rotated it on Sep 5** — that rotation is the entire reason this is a log entry and not an incident.
**★ AND `updated_at > recovery_sent_at` IS NOT EVIDENCE OF A PASSWORD CHANGE — IT IS TRUE BY
CONSTRUCTION.** GoTrue stamps `updated_at` when it writes `recovery_sent_at`, so the two differ by
~0.4s on every reset request and a naive "was the row changed after the reset" column reads TRUE
for an attack that did nothing. The load-bearing signals are `last_sign_in_at` and the newest row
in `auth.sessions`: a completed reset issues a session, so **no new session means the link was
never redeemed.** Nearly reported a takeover off a column that cannot mean what it looks like.
**FIXED: the demo account's EMAIL was rotated too, not just its password.** The address was
published in four repo files, so it was permanently guessable and permanently reset-spammable —
and every attempt eats the project-wide **30/hour** email budget that real users' resets and signup
confirmations come out of. The new address is unpublished and is NOT written anywhere in this repo;
it lives in App Store Connect's review notes beside the password, per the one-place rule. The
update cleared `recovery_token` in the same statement, which also killed the live link sitting in
Mo's inbox. Verified after: both `auth.users` and `public.profiles` carry the new address,
`email_confirmed_at` intact (no re-confirmation needed), and the old address resolves to 0 rows.
**★ THE BIGGER QUESTION MO ASKED — "can they find other people's emails?" — IS MEASURED AND THE
ANSWER IS NO.** Two independent checks, because the repo and the API are different attack surfaces:
  * **The repo.** Scanned EVERY BLOB that has ever existed (`git rev-list --objects --all` ->
    `cat-file --batch`, deduplicated by blob, which is far faster than per-commit pickaxe over a
    20k-line file and strictly more complete than scanning diffs). **14 distinct address-shaped
    strings in all of history**: four `@getseshd.app` (the demo personas + the Resend sender),
    seven obvious fixtures (`t@t.com`, `mo@example.com`, `real@person.com`…), a pooler connection
    username, one PNG filename matched by the regex, and **Mo's own personal Gmail**, which was at
    the time the support contact on privacy/terms/support.html (see the resolution below). Targeted
    pickaxe agrees: the two real non-Mo users appear in **0 commits**. The structural reason is that
    user data lives in Supabase and the app never commits it.
  * **The live API.** As `anon`: `public.profiles` -> **0 rows, 0 emails**, and `public_profiles`
    -> 4 rows with **no `email` column at all**. The column-limited view is doing its job.
**★ RESOLVED Sep 15 2026 — the published contact is `support@getseshd.app`**, on privacy.html,
terms.html, support.html and the App Review notes in `appstore-submission.md`. His personal Gmail
was the support contact on three public pages, so it was scrapeable AND it is his login address —
anyone reading the site could aim `/auth/v1/recover` at it, which is exactly the shape of the Sep 11
scanner incident against the demo account. The ImprovMX catch-all already forwards the whole domain
to him (verified live: `mx1`/`mx2.improvmx.com` at priority 10/20), so nothing had to be created and
no mail is lost. **The decoupling is the point, not the address** — a published contact must never
be an address that can sign in. Git history still holds the old one and always will, which is a
reason to rotate a LOGIN, not a reason to keep publishing it.
**Mo-side, not done from here:** App Store Connect's own "Support URL" already points at
support.html so it needs nothing, but if a contact EMAIL is set in App Store Connect (App
Information, and the App Review notes field) it still reads the Gmail — paste the updated notes
from `appstore-submission.md` on the next submission.

## ★★★ THE STREAK JUDGED EVERY PAST WEEK AGAINST TODAY'S TARGET, AND ONE ILL WEEK RESET IT (Sep 15)
Mo: "I accidentally messed up my streak, anyway to get it back?" It had broken CORRECTLY — target
2, the week of Sep 7 he logged 1 because he was ill — so there was no bug in the number. Looking at
`calcWeeklyStreak` to answer him found two real ones next to it, and both punish the user for
something that is not slacking.
- **★ RAISING YOUR WEEKLY TARGET RETROACTIVELY WIPED A GENUINELY-EARNED RUN.** The streak
  recomputes the WHOLE history on every render against the CURRENT `weeklyTarget`, so going from 2
  to 3 re-judged every past week against a goal the user did not have at the time. Measured on
  Mo's real dates: a 17-week run becomes **1** the instant the button is tapped, with no warning
  and no way back except lowering the target again. The app punishing you for getting more
  ambitious is close to the worst thing a streak can do. `profiles.weekly_target_history` records
  the boundaries — `[{ until:"YYYY-MM-DD", target:n }]`, "target n applied to every week that
  STARTED before `until`" — and `targetForWeek` reads them. **An EMPTY history reproduces the old
  behaviour exactly**, which is what makes it safe for every existing row: it is backward-compatible
  by construction and only starts mattering at the first change made after it ships. There is no
  way to recover what someone's target was last March and inventing one would be worse.
  **★ THE BOUNDARY IS THIS WEEK'S MONDAY, NOT THE DAY OF THE CHANGE, AND READING THE CODE BACK IS
  WHAT CAUGHT IT.** The first cut recorded `until = today`, which makes the CURRENT week a past
  week — so the walk judged it against the OLD target while `countingThisWeek` judged it against
  the NEW one. Lower your target mid-week and the two disagree: the easier test says the week is
  made (status "active") while the harder one breaks the run at step 0 (count 0). A card reading
  "active" above a zero. Anchoring to Monday means this week always uses the target the pips and
  the "N/M" caption are already showing, which is the only value consistent with what is on screen.
  Red-proofed: restoring the day anchor fails four checks, including the count dropping by exactly
  the current week. Measuring found the two bugs above; READING found this one — the pair is the
  point.
- **★★ THE GRACE WEEK SHIPPED FREE AND WAS SWITCHED OFF HOURS LATER — `STREAK_GRACE_EVERY_WEEKS`
  IS `0` (Mo, Sep 15 2026): "just remove the Grace week for now, might do the paid version in the
  future instead."** He is right that the two compete: a free forgiven week is precisely the
  product a paid restore would have to beat, so giving one away first prices the other at zero.
  **0 is the whole switch** — the walk's `graceEvery > 0` guard short-circuits, `graceUsed` is
  always 0, `savedWeek` is always false, and the behaviour is byte-identical to before grace
  existed. The branch STAYS in the walk, tested, because the parked paid restore plugs into it;
  deleting it would mean rebuilding it from memory later. **Mo's own streak went back to 0 with
  it, and that is not a bug to work around** — see the next bullet.
  **★ AND AT 0 THE CARD DOES NOT SHOW A ZERO — IT DISAPPEARS.** `if (!ws.count && !ws.thisWeek)
  return null` has always been there and was invisible while grace held the number up. Measured on
  Mo's real dates the moment the flag flipped: count 0, thisWeek 0, so the streak card is simply
  ABSENT from the tracker screen until he logs something this week, at which point it returns as
  "THIS WEEK 1/2" and then "WEEKLY STREAK 1". That is correct behaviour and it looks exactly like
  something broke, so it is worth saying out loud rather than letting it be reported as a bug.
- **★★ THERE IS NO STORED STREAK, SO "GIVE IT BACK AND THEN REMOVE IT" IS NOT A THING THE APP CAN
  DO — AND THAT SHAPES THE PAID FEATURE TOO.** Mo asked to keep the grace just long enough to get
  his 17 weeks back and then take it out. It cannot work: `calcWeeklyStreak` recomputes the entire
  run from `workoutDates` on every render, so the number is a FUNCTION of the logged workouts, not
  a row anybody can edit. Remove the grace and the streak re-breaks the same instant — the same
  reason seeding and deleting fake workouts would not have worked either. **Anything that
  "restores" a streak has to be a stored EXCEPTION the walk consults** (`{ week, source }`), which
  is exactly the shape the PARKED IDEAS entry describes. Worth saying out loud to Mo when it comes
  up, because "just give it back" is the natural ask and the honest answer is architectural.
- **★ REMOVING THE MECHANISM MEANT REMOVING ITS LABEL, OR SHIPPING DEAD UI.** The card's kicker
  had a `ws.savedWeek ? "STREAK SAVED"` branch; with grace off `savedWeek` can never be true, so
  that is UI nothing can reach — the `showGroupShare` class, which sat dead for six weeks here.
  Deleted with the flag. **Re-enabling grace is therefore TWO edits, not one**, and the label is
  not decoration: a count that survives a week the user KNOWS they missed reads as a bug unless
  something on screen says otherwise. It keys on `savedWeek` ("the MOST RECENT COMPLETED week was
  forgiven"), never on `graceUsed > 0`, which would leave the label stuck on for months. Both
  halves of that reasoning now live beside the constant in `insights.js`, since the code that
  needed it is gone from `App.jsx`.
- **★ AND THE GUARDS SPLIT IN TWO WHEN THE FLAG DID, WHICH IS THE REUSABLE PART.** Every `[grace]`
  section in `sim_streakgrace` now passes `graceEvery` **explicitly** — testing a MECHANISM the
  paid restore will plug into — while a new `[shipped]` section is the only thing that reads the
  flag, asserting the default is off both as a constant and behaviourally. Had the grace sections
  kept relying on the default, they would have silently become tests of the shipped behaviour the
  day it moved and the file would have gone on printing PASS while meaning something else. Same
  split in `pw_streakcard`, whose surviving value is now the RETROACTIVE-TARGET path (scenes 2 and
  3 are the same fixture differing only in whether the boundary exists — a paired control, so a
  green 2 means the history did the work). Red-proofed as two separate mutations: grace back on →
  2 failures naming the card text `"STREAK AT RISK10wks · 1/2"`, the walk ignoring the history →
  2 failures, and in both the paired control stayed green.
- **★ AND THE GUARD CAUGHT A DEFECT IN MY OWN FIX ON ITS FIRST RUN: A GRACE SPENT PAST THE END OF
  THE RUN.** The walk always finishes by running off the start of the user's history into empty
  weeks, so the LAST thing it ever did was forgive a week with nothing behind it. A perfect
  21-week run came back `graceUsed: 1` — "streak saved" on a card belonging to someone who has
  never missed a week. Graces are held PENDING and committed only when a week actually counts
  (`lastGraceStep` is still set immediately, or the spacing rule cannot see a pending grace and the
  walk forgives two trailing weeks in a row). It also silently changed Mo's number from "2 forgiven"
  to the honest "1".
- **★ AND THE FIRST DRAFT'S `streak > 0` GUARD BLOCKED THE ONLY CASE GRACE EXISTS FOR.** I added it
  to stop a lapsed account walking back to a run it abandoned — and measured against Mo's real
  dates it returned **0**, because the FIRST week the walk reaches is the one he just missed, so
  `streak` is always 0 there. The spacing rule already does that job: a lapsed account hits a
  second consecutive gap one step later and stops. **I would not have found either of these by
  reading; both came from driving the real function over real data.**
- **`storeStreak(store, plusDateKey)` is the one store-shaped call.** Eight sites had hand-written
  `store.weeklyTarget || 3` and would each now need the history threaded too — the N-copies-drift
  class. The friend-stats call in `DiscoverScreen` deliberately stays raw: it passes a FRIEND's
  dates and target, and their history is not in `public_profiles` (nor should it be — the column is
  NOT in that view, which lists its columns explicitly for exactly this reason). Grace still applies
  there, because grace lives inside `calcWeeklyStreak` itself.
- **Found while threading it: History's `weeklyStreak` was DEAD** — assigned, never read, and
  passing no target so it silently used the default 3 whatever the user had chosen. A wrong number
  recomputed over every workout date on every History render and displayed nowhere. Deleted.
- **Sim: `sim_streakgrace`** (45 checks, clock pinned via `opts.now` — a streak test that reads the
  wall clock passes at one hour and fails at another, the `sim_bbgate` scar). Red-proofed as TWO
  SEPARATE mutations because the fixes are independent: grace removed → **7 failures**, target
  history ignored → **5**, both exit 1, and in each the `[control]` checks stay green. Swept across
  eight timezones including the sub-hour ones. **Reverting the file wholesale was NOT a valid red
  proof** — the old revision does not export `storeStreak`/`targetForWeek`, so the sim died on an
  import error, which is the documented "an import error is not a red result" trap; the bugs had to
  be reintroduced in place. `pw_persistence` additionally asserts the boundary rides the SAME PATCH
  as the target (a boundary that only reached `setStore` would look saved and be gone on the next
  foreground), and `sim_settingsrace` covers the new field — verified by instrumenting its own
  extraction rather than trusting a green tick, then red-proofed by removing it from the guard.
- **`get_streak_at_risk_candidates` (the Sunday push) does not know about grace — MOOT while grace
  is off, and the note is kept because it comes straight back if it is ever switched on.** Its
  `join prev_week` is an INNER join, so during a forgiven week it would simply not fire: a missed
  nudge, not a wrong one, and a server-side SQL change in its own right. It also does not know
  about `weekly_target_history`, which is NOT moot. READ OFF THE LIVE FUNCTION rather than assumed:
  it qualifies on `pw.cnt >= coalesce(p.weekly_target, 3)` and tests this week against the SAME
  number, so BOTH weeks are judged at today's target and the push can disagree with the card in
  either direction after a change. Raise 2 -> 3 and last week's 2 no longer qualifies, so a live
  streak gets no nudge; lower 3 -> 2 and last week's 2 does qualify, so it nudges about a run the
  card correctly shows as already broken. (`date_trunc('week', …)` is Monday-anchored, so the week
  boundary itself does agree with `weekStart`.) Harmless at this user count; fix it in the same SQL
  pass if either is ever touched.

## ★★ THE GUEST MIGRATION'S RETRY PASS COVERED ONE TABLE OF THREE (Sep 10)
Mo, relaying a friend: "he tried the app without signing in and made a workout (create your own
program) and it didn't save." **The pure-guest path is FINE and that was measured, not assumed** —
driven end to end in a real browser (welcome -> Start Tracking -> "or build your own" -> name it ->
add an exercise -> Save -> RELOAD), the program lands in `seshd_v1.programs` and renders after the
relaunch. So the reported flow did not reproduce, and the honest answer was to say so rather than
to invent a cause.
**What the hunt DID find is one step along the same path, and it produces exactly that symptom.**
`migrateGuestData` uploads programs, PRs and history when a guest creates an account. The Sep 1
work added `failedRows` + **a one-retry pass to `workout_history` ONLY**. Its two neighbours in the
same `try` block, ten lines apart, counted a failure and dropped the row. So a program whose single
POST failed transiently (flaky gym wifi is the normal case) was counted honestly into the toast and
then LOST — and because `loadUserData` REPLACES `programs` wholesale from the server on the very
next foreground, it was gone from the PHONE too, with nothing left to retry from. Identical shape
to the history bug that block is already commented for, in the lines beside it: **one guard that
didn't get copied**, now the fourth recorded instance.
Fixed: both use `?on_conflict=id` / `?on_conflict=user_id,exercise_name` upserts with the same
`queueWrite` retry, so an offline retry lands in the durable queue instead of evaporating. **Naming
the conflict target is what makes the retry safe** — a bare POST re-sent after a 20s timeout whose
write had actually landed would 409 on the primary key. Programs now retry **BEFORE** the
`active_program_id` PATCH, because that column is an FK onto `programs.id`, so a failed program
used to take the PATCH down with it too.
Sim: `sim_guestmigrate` gained a section that fails the FIRST POST to each table exactly once (a
PERMANENT failure would prove nothing about retrying). Red-proofed at **6 failures** against HEAD
with both `[control]` checks green, the old code's URL printing as bare `/rest/v1/programs`.
**★ AND THREE OF THE PROBE'S OWN DEFECTS ARE DOCUMENTED CLASSES, HIT AGAIN.** The fetch stub's
parameter is named `opts` and it **SHADOWED** `runMigration`'s own `opts`, so `failOnce` was always
undefined, no injected failure ever fired, and the retry checks read RED against correct code — two
steps from "fixing" a bug that did not exist. Two checks passed **vacuously** because `.every()` on
an EMPTY array is `true`, so they were green on a build that wrote nothing at all (gated on
`length > 0` now), and only the `[control]` checks exposed it. And the Playwright driver's
`getByRole("button",{name:"Save"})` matched the guest banner's **"Save progress"** (`exact:true`
fixes it). *A red-proof that reports failures against code you have already fixed is a probe bug
until proven otherwise.*
**Two process scars paid again, both already in this file:** a wait-loop polling
`pgrep -f run_sims.mjs` **matched itself** and spun until timeout (use `run_[s]ims`, or poll a
file); and the publish `-x` list was written from memory instead of copied from
`api/app-update.js`, so `icon-*.png` excluded **`icon-192.png`** — the ONE image the native shell
loads. `ota_assets_check` caught it, which is exactly why that guard is mandatory rather than
advisory: nothing else here can see a 404 that only happens on device.
**Open, and it needs Mo:** whether the friend ever created an account. If he did, this was his bug.
If he genuinely never signed in, the remaining suspect is device-only — iOS purging the WebView's
localStorage — which a GUEST notices and a signed-in user never does, because a guest has no server
copy to restore from.

## ★★★ ACTIVITY STOPPED BEING "WHO TOUCHED MY POSTS" (Sep 9)
Mo: "The Notification Center/tab should show follows, likes, comments and what else?" — and the
premise was already wrong: **follows were NOT in there.** Every row was derived from `store.posts`,
which can only answer "who engaged with something I posted", so a follow — not attached to any post
— had nowhere to go. The app promised one anyway: Settings carries a **"Follows" toggle** and
`send-activity-push` has always fired *"X started following you"*. Miss the push and the follow left
no trace in the app at all. Added: follows, follow requests (with inline Accept/Decline), likes on
my own comments, replies, and coach-code redemptions.
**No schema change was needed and that was CHECKED, not assumed:** `follows.created_at` and
`coach_links.redeemed_at` already existed, so `created_at` rides on the EXISTING follows query
rather than a second round trip. Only the two comment queries are new.
**★ THE REAL WORK WAS COLLAPSING TWO PASSES INTO ONE.** The badge and the list were separate
computations over `store.posts` and had already drifted once (the count included events whose actor
was unknown while the list dropped them — a badge of 1 over a screen reading "No activity yet",
unclearable by looking at it). Adding five types to two parallel passes is five more chances at
exactly that. `buildActivityEvents(store, currentUserId)` is the only definition now and **the badge
is its LENGTH**; `keyOfActivityEvent` likewise. Both module-level and exported, so they are testable
without rendering the screen.
**Definitions where the schema had no direct answer, and they are judgement calls worth knowing:**
`comments` has **no `parent_id`**, so a "reply" is *someone commenting after me on a post I do not
own* — posts I own already report "commented on your post". `comments.likes` is a **bare id array
with no timestamp**, exactly the kudos shape, so its key omits one for exactly the kudos reason.
**★ THE COACH ROW IS DELIBERATELY NOT GATED ON A KNOWN ACTOR, unlike every other type.** The others
are social and a nameless row is worthless; this one says *somebody can now read your entire
training history and PRs*. `Avatar` already renders "?" for an absent user — but that means every
`ev.user.x` on that row needs a guard, and `ev.post.workout` had to become `ev.post?.workout`.
**`follow` and `follow_request` share ONE dismissal key** (`follow:<id>:<created_at>`): they are one
row in `follows`, so accepting a request you had dismissed must not pop the resulting "started
following you" back onto the screen. A follow DOES carry its own timestamp, so unlike kudos its key
can include one, and a genuine unfollow-then-refollow correctly makes a new row.
**Re-baseline bumped to v4** — third time this rule has been paid. `seenActivityCount` is a
persisted COUNT and this changed what it counts; without it a user with 40 followers opens the app
to a badge of 40 for people who followed them months ago.
**All three fetches are BEST-EFFORT and that is load-bearing:** they run inside `loadUserData`,
which is what sets `dbReady`, so a throw would take out the entire boot for a NOTIFICATION LIST.
The `in.()` list is capped at 25 posts for a **URL** reason, not a row reason — 100 uuids is a
~3.8kB request line, inside the usual 8kB limit but not inside every proxy's, and Cloudflare fronts
this.
**★ VERIFIED AGAINST THE REAL POSTGREST, NOT THE STUB.** Both new URLs returned **200 `[]`** through
`net.http_get` with the public anon key — and the negative control, a deliberately bad embed,
returned **400 PGRST200 "Could not find a relationship"**. Without that control the two 200s would
have been a query that could not fail. The audit went one better and got REAL ROWS back, which is
what proved `posts!inner(...)` returns an **object** and not an array — had it been an array,
`c.posts?.user_id` would be `null` and the whole reply feature would have shipped silently dead.

### ★★ THE AUDIT FOUND THREE, AND THE FIRST IS A NEW SHAPE OF AN OLD SCAR
Run BEFORE publishing, which is the whole point of that rule — none of this reached a phone.
- **★★ ONE COMMENT HAD TWO DISMISSAL KEYS, AND WHICH ONE IT GOT WAS DECIDED BY FEED PAGINATION.**
  A comment on a post I do not own is a `mention` while that post is on the newest-30 feed page
  (that pass walks `store.posts`) and a `reply` once it ages off (that pass walks the separately
  fetched `commentPeers`) — and the dedup between them can only fire while BOTH sources see it.
  Keyed by type, dismissing it in one state left a key that stopped matching in the other, so the
  same comment came back **un-dismissed with the "Show N hidden" affordance gone** — nothing on
  screen said it had ever been dismissed. Measured in both directions. This is the documented
  "a key that changes spuriously resurrects a dismissed row" class, driven by PAGINATION rather
  than by re-serialisation. Fix: `comment`/`mention`/`reply` all key on the **comment id alone**.
  They are disjoint for any one comment, so one key per comment cannot collide across them.
  **The general rule: never key a dismissal on a TYPE that is itself derived from which page of a
  paginated list the source happened to be on.**
- **★ A BLOCKED PERSON WAS REPORTED IN ACTIVITY, USERNAME AND FULL COMMENT TEXT — AND THE SERVER
  CANNOT COVER IT.** The `comments` SELECT policy applies `is_blocked_between` to the POST'S OWNER
  only, never to the comment's AUTHOR, so a blocked account's text arrives perfectly legitimately.
  `PostCard` already filters blocked authors out of a post's comments for exactly this reason; that
  filter never existed on this screen. **Pre-existing for kudos/comments, newly worse**:
  `commentPeers` pulls comments from posts NOT on the feed page — content that previously never
  reached the client at all — and turns it into a notification. Filtered at the FINDER so it covers
  every event type at once, and `store.blockedUsers` added to the memo deps with it. Note the block
  is symmetric, so this also covers someone who blocked YOU.
- **A whole-array rollback discarded whatever a refetch brought in mid-flight** (measured: a new
  follower vanished from Activity until the next refetch). Targeted at the one row now. **NOT the
  `nextOrder` scar** — the audit checked specifically: `prevRow` is read eagerly, not captured by a
  side effect inside a `setStore` updater, so it can never be spuriously `[]`.
- **Adjacent, pre-existing, fixed: `handleSignOut` never cleared `seshd_seen_activity_count` or
  `seshd_dismissed_activity`.** That list grew twice for this exact shared-phone reason and neither
  pass reached these two. The seen count is a persisted BASELINE, so the next account inherits it
  and sees NO badge until its own activity exceeds it — and this release makes that number much
  larger. **Clearing the keys is not enough**: both are `useState` initialisers and `AppInner` never
  unmounts across a sign-out, so the state has to be reset too.
**Guard: `pw_activityevents`** (28 checks), each fix red-proofed SEPARATELY — the block filter at
**4 failures** (rows 7 vs 5, badge 7) and the key fix at **2**, with every `[control]` staying green.
**★ AND TWO OF ITS OWN CHECKS WERE DEFECTIVE FIRST, BOTH DOCUMENTED CLASSES.** Section 7 used a
`:has-text` locator plus `.last()` which silently fell through to the last Dismiss button on screen
— a different row entirely, since rows sort newest-first — so it **reported PASS having dismissed
the wrong row**, and the real check then failed for a reason that had nothing to do with the app.
And section 6 was **VACUOUS**: the blocked user was not in the profiles stub, so `buildActivityEvents`
dropped their rows as "unknown actor" rather than as "blocked", and the check passed against a build
with **no block filter at all**. *A fixture that is accidentally right because of what it omits is a
future misdiagnosis, not a passing test* — and *a red-proof that stays green means the mutation was
wrong at least as often as it means the check is worthless.*
**Honest limit on live data:** `coach_links` has **0 rows** and `comments` has 17, so the coach,
reply and comment-like types are mostly guards against future events rather than things anyone will
see this week. The follow types have real data immediately.

## ★★ MO CUT THE GRAVEYARD AND THE NAV PUMPKINS ONE DAY AFTER SHIPPING THEM (Sep 9)
Three asks, all from his phone: "The stuff you added for Halloween on bottom left, move to bottom
right and change them to something else"; "for all 3 themes change the pictures we have on the 3
buttons"; "remove the tiny pumpkins inside the nav bar, doesn't look good, maybe add other things
either on top or bottom of that." Same shape as the crow and the boat: **things that read fine in a
frozen screenshot here and did not survive a day on a real screen.** The graveyard and the pumpkins
were both shipped the day before, both with green guards, and both are gone.
- **The bottom-right scene is a HAUNTED HOUSE AND A DEAD TREE, not three grave markers.** The slot
  is unchanged and is still why it exists (every sibling theme stands something on the ground), but
  the graveyard was three variations on ONE idea — cross, headstone, clawing hand — where a house
  with a tree is a PLACE with a thing in it. The tree goes on the RIGHT because the group bleeds
  off the screen edge and a tree cut by the edge reads as continuing past it while half a house
  reads as broken. Heights (138/152) are set by the NAV, not by taste: on device the pill occupies
  42..92px above the bottom, so these clear it by 46 and 60.
- **★ HALF OF THE HALLOWEEN SHEET IS A WHITE BACKING LAYER, NOT INK.** Every dark shape on that page
  is paired with near-white fills that vanish once a glyph is flattened to one colour — and they
  were HALF the extracted weight (the house came out at 15.2k characters and is 7.7k without them).
  Filter on the fill's own colour, then LOOK: the windows survive because they are HOLES in the
  dark fill, which is not something a colour filter can tell you. Twelve new glyphs came to 36.8k
  chars this way against 57.3k unfiltered.
- **★★ A MARK IS PAINTED IN THE THEME'S ACCENT, SO ONLY A SHAPE-CARRIED GLYPH CAN BE ONE — AND
  THAT RULED OUT THREE OF THE FIVE FALL CANDIDATES.** The Quadball snitch lesson, re-run as a
  measurement rather than recalled: the fall sheet's ACORN, PUMPKIN and GOURD were all traced,
  rendered flat, and rejected on sight — a single-colour acorn is an egg, a single-colour gourd is
  a pear, and a single-colour pumpkin is a plain ball. The pumpkin was the only one worth rescuing
  and it is the set's one TWO-TONE glyph: body in the accent with its ribs kept as a darker group
  over it, which is exactly what the old hand-drawn mark's rib strokes were already there to do.
  New marks: Halloween **witch / owl / cauldron**, Fall **rowanleaf / berries / pumpkin**, Summer
  **dolphin / starfish / shell**. `MARK_PLANT` gained cauldron and pumpkin (both sit on the ground,
  both flush at the bottom of their own box, so their base is exactly 1.0 unlike the hand-drawn
  ones) and lost palm and tree; `PALM_MARK_PATHS` went with them rather than being left as dead
  code — the `grave2` lesson, since nothing in the battery scans for an unreferenced object key.
- **★ THE NAV CAT CANNOT LIVE INSIDE THE PILL, AND THAT IS THE STRUCTURAL DIFFERENCE FROM NavSnow.**
  Snow SETTLES ON the bar, so drawing it as the pill's first child gets the rounded-corner clip for
  free. A cat SITS ON TOP of the bar, so the pill's own `overflow:hidden` cuts it in half. The
  nav's scale/translate therefore MOVED off the pill onto a new wrapper that holds both, so the cat
  rides the shrink instead of detaching from it by a few pixels every time the user scrolls.
  One object deliberately: "several at different heights read as a place" is a rule about a ground
  scene floating in empty space, and a cat on a bar is a bird on a wire — it has something to sit on.
- **Two placement bugs found by rendering, not by reading.** At `right:22%` the cat sat directly on
  the haunted house's own tower and disappeared into it — two ornaments in the same ink, one behind
  the other; it is at 55% over empty canvas now. And `DECOR_INK_SOLID` already carries a 0.5 alpha,
  so an `opacity:0.5` on the svg multiplied to an effective 0.25 and the cat read as a smudge on the
  bar's glass. **Check what alpha a shared ink token already carries before adding another.**
- **★ AND THE NEW GUARD MEASURED THE BOX INSTEAD OF THE INK, WHICH ITS OWN RED-PROOF EXPOSED.**
  `pw_themes` 4n asserts the ground scene clears the nav as the nav sits ON DEVICE (>=92px) rather
  than as Chromium draws it — the pumpkins' whole lesson. Its first version read
  `getBoundingClientRect()` on the `<svg>`, which keeps its declared height however small the
  drawing inside it gets: shrinking the scene from 152 to 70 left it reporting a healthy 152 and
  PASSING. It converts `getBBox()` through the viewBox scale now. Same class as the planted-mark
  guard, which had to stop reading rects for exactly this reason. Red-proofed at both checks
  failing with real numbers (`sceneRise:70`, `insidePill:true`, `ridesShrink:false`).
- **★ AND FIVE OF THE SIX GHOST DRAWINGS HAD BEEN SITTING UNUSED** (Mo: "we have multiple ghosts
  pictures so make sure to use all 6 different ghosts for variety"). The sheet draws six and the
  extraction wired one, so two thirds of the art shipped as dead weight — and the single entry ALSO
  carried the white backing copy of its own outline, so it cost 1,994 characters where the filtered
  glyph is 997. All six together are 6.4k. **One spawn per drawing, indexed, NOT a random pick from
  six**: "use all six" is a property of the array, and a random pick can legitimately draw the same
  ghost three times. `left` is spread by index too, because six independent randoms over one range
  clump often enough to look like a bug and a ghost is on screen for ~30s.
  **★ THE GUARD COMPARES PATH DATA, NOT THE INDEX, AND THE RED-PROOF IS WHY.** Pointing every spawn
  at `ghosts[0]` still reports six ghosts, six distinct `data-ghost` indices, six animations and
  passes 4o and 4p — it is invisible to every other check and looks only like less variety.
  `pw_themes` 4s asserts six DISTINCT sets of `d` attributes; red-proofed at `distinct:1` with
  `indices` still reading 0-5, which is exactly the trap an index-based check would have fallen into.
- **4n1b is the one that matters structurally**: it asserts the cat is NOT a descendant of the pill,
  sits on its top edge, and shares a transformed ancestor with it. "It renders" is true of the
  broken version too.

## ★★★ THREE THEMES GOT THE ARTIST'S OWN VECTORS (Sep 9) — and the probe caught a clipped bat
Mo bought three licensed decoration sheets and asked for "changes to make themes look better".
Halloween, Fall and Summer now draw traced ornaments where they drew hand-made primitives.
**★ THE SHEETS ARE NOT IN THE REPO AND MUST NOT BE ADDED** — same rule as the body-map art: the
repo is public and the licence covers the app, not redistribution. The extractor lives in the
session scratchpad, and the only thing committed is the extracted path data. The three sheets are
`AdobeStock_2121519050` (Halloween silhouettes), `AdobeStock_667117109` (autumn leaves) and
`AdobeStock_2109309309` (beach line art) — catalogue numbers, so a future session can ask Mo for
the right file rather than guessing; the files themselves stay with him.
**★ THREE EPS DIALECTS IN THREE FILES, AND MO'S LABELS WERE SWAPPED.** Two sheets use Illustrator
shorthand (`mo`/`li`/`cv`/`cp`/`f`) with `cmyk` or `rgb`; one is plain PostScript longhand
(`moveto`/`curveto`/`fill` + `setrgbcolor`) with no `%%EndPageSetup` and y-UP, so it needs
`y = H - y`. And the file Mo called "halloween" is the BEACH set while the one called "summer" is
the Halloween set — established by RENDERING them, not by trusting the names.
**★★ CLUSTER SUBPATHS, NOT SHAPES.** In the Halloween sheet a SINGLE fill draws every bat on the
page, so grouping at shape level collapses the whole sheet into one blob. Crop by the CENTRE of
each subpath's bbox — centre, not overlap, or a big neighbouring leaf whose box merely reaches
into the rect gets dragged in.
**★★ AND SUBPATHS OF ONE FILL MUST STAY IN ONE `<path>`, OR EVERY HOLE IS WELDED SHUT.** These
sheets punch eyes, jack-o'-lantern faces, fence gaps and gravestone lettering as REVERSE-WOUND
subpaths of the same fill. The first extraction emitted one `<path>` per subpath and came back
with a plain pumpkin where a carved one is, an owl with no eyes and a skull with no sockets —
and nothing about it looked broken. Carry the shape id through the crop and group on the way out.
**★★★ THE SAVING IS COORDINATE PRECISION, AND THE NORMALISER'S ANCHOR IS A TRAP.** Raw art
carries 4-digit coordinates at 2dp (~7 chars a number); normalised into a 100-unit box at 1dp
they are ~4, and 0.1 of that box at the 34px these render at is 0.034px — under a device pixel at
3x. That is ~35% off every glyph. **But the first normaliser CENTRED the ink in a 100x100 square
while returning the INK's w/h**, so `viewBox="0 0 w h"` — the obvious thing to write at the call
site — clipped every glyph whose aspect was not 1:1. It shipped into the source: the BAT (100 x
35.8) would have been the top third of a bat. **Found by rendering a gull at five sizes and seeing
one wing** — the probe that was checking something else. Anchor the ink at the ORIGIN so
`viewBox="0 0 w h"` is exactly right, and re-render every glyph after changing an emitter.
**What each theme got, and why that and not more:**
- **Halloween — Ghost, Spider and Bat re-glyphed, plus a GRAVEYARD.** The ground layer is the one
  thing it lacked that every sibling has: Winter settles snow on the nav, Spring grows grass, Fall
  skitters leaves, Summer plants the palm, Quadball stands the hoops — and Halloween had NOTHING at
  the bottom once the pumpkins moved into the nav pill. A leaning cross, a skull gravestone and a
  hand clawing out of the ground, three heights on one line (one object reads as a sticker, several
  of different heights read as a place). **Heights are set by the NAV, not by taste**: the pill
  occupies 42..92px above the bottom on device, so anything shorter is invisible there while
  looking fine in Chromium — tops clear it by 46/30/14px. The traced ghost also DELETES a
  hardcoded `#0f0a16` (the Halloween background painted into the eyes); its eyes are holes.
- **A MOON WAS BUILT AND CUT.** 404 chars, and it had no home: `top:13%` parked it on the Quick
  Start card beside the seasonal mark and the chevron, and every band that clears the tab row (43-87
  fixed px) is a band that holds content. Halloween already has a fixed top anchor in its two corner
  webs, so it was additive-for-its-own-sake — the same call Mo made on the crow and the boat.
- **AND THE R.I.P. GRAVESTONE WAS CUT FOR BEING LEGIBLE.** It is the prettiest stone on the sheet
  and its lettering renders as a readable WORD at the bottom-left of a fitness app. Decoration that
  reads as copy is the one thing this layer must never do; a CROSS says graveyard with no text at
  all, and costs 916 chars against its 3,738.
- **Fall — SIX SPECIES where there was one.** Ginkgo, oak, red maple, japanese maple, horse
  chestnut and a yellow oak, each with the artist's own colours and veins, for 7,049 chars total —
  the old glyph was ONE lanceolate blob recoloured three ways, which is what `LEAF_TONES` existed
  for. `GroundLeaf` draws from the same set instead of keeping its own tinted copy.
  **★ `fillOpacity`, NOT `opacity`, on the leaf group** — `pw_themes` 4p counts `g[opacity]`
  wrappers per theme to prove every traveller goes through `DECOR_MOVING`, so a second opacity
  attribute per leaf doubles fall's count and pushes the max past 0.5. The check would have gone
  red for a reason that has nothing to do with what it guards.
- **Summer — the seagull only, and that is the honest answer.** The beach sheet is INK-DRAWN line
  art with visible brush texture: measured at 34px the crab, turtle, fish and hibiscus are
  scribbles, and the style does not match Summer's own flat sun and palm. `gull2` is the exception
  — a plain two-tapered-wing bird at 330 chars, where the hand-drawn one was a constant-width
  stroke, and a stroke cannot taper. Everything else on that sheet was left; the palm island
  (17,745 chars) is not worth swapping for one Mo already approved after six redraws.
**Deliberately NOT done, so it is not re-litigated:** the CornerBranch keeps its own leaves (its
offsets are tuned to the pixel against the wordmark and the tab row across three rounds — swapping
its glyphs changes the ink footprint and re-opens that); the ThemeMark glyphs stay hand-drawn,
because the ACORN cannot survive flattening to one colour — its cap is what identifies it, so as a
silhouette it reads as a pear. That is the Quadball snitch lesson again: **only a SHAPE-carried
glyph can be repainted in an arbitrary accent.** The maple and oak leaves would flatten fine, so a
`leaf` mark swap is available if it is ever wanted.

## ★★★ THE FEMALE MAP IS THE ARTIST'S OWN VECTORS NOW — FOUR ROUNDS ENDED BY BUYING THE FILE (Sep 8)
Mo, of the drawn map that shipped in `2026-09-08f`: **"stop it needs to be way better like the male
version."** He then sent two watermarked comps, stopped me mid-trace on both — *"Stop. I'm working
on downloading the right file I bought"* — and produced a **licensed Illustrator .ai**. That ended
the problem in one step, and the lesson is worth more than the map: **four rounds (warp → declaw →
redraw → trace) all failed for the same reason, and none of them was a technique problem.** A
360x224 raster cannot carry ~78 individually-shaped muscles per view; a warp changes proportions and
a declaw removes barbs, but **neither can change what the artwork DEPICTS**. The `.ai` carries 327
closed subpaths — 312 at the muscle colour, ~78 per figure — i.e. the male map's own order of
detail, as real Béziers. **There is no tracing anywhere in the pipeline now.** When three attempts
at a drawing miss, the answer is usually better SOURCE, not a better algorithm.
**★ THE ARTWORK IS NOT IN THE REPO AND MUST NOT BE ADDED.** The repo is public and the file is
licensed for the app, not for redistribution — the same rule this file applies to credentials.
`build/bodymap/gen.mjs` takes its path as an argument; Mo holds the file. Regenerate with
`node build/bodymap/gen.mjs <path/to/AdobeStock_858843878.ai> --write`. The generator is committed
(`git add -f` — `build/` is gitignored) with `eps.mjs`, `geom.mjs` and a README, because a data file
whose generator lives only in a scratchpad can only be hand-edited after the next container recycle.
**★★ "CUT IT LIKE THE MALE" IS A GEOMETRY PROBLEM WITH A CLEAN ANSWER: CUT WITH A CHORD, NOT A
CLIP.** Mo asked to cut feet, hands and head, which is right because the male map has none of them.
A polygon clip would have turned the artist's curves into polylines — the whole point of buying the
file. `geom.cutChord` instead finds where the outline crosses a chord, drops the arc containing the
part being removed, and closes with the straight chord: **only the two segments a cut actually
splits are recomputed, and by de Casteljau rather than resampling.** Five cuts per view (neck, two
wrists, two ankles), each landmark MEASURED off the silhouette's own scanline profile rather than
hardcoded — the wrist is the last width minimum before the hand flares, and its chord is
perpendicular to the arm axis, because the arm hangs at ~37° and a horizontal cut there is visibly
oblique. Six muscles straddled a cut and are trimmed by the same line (`geom.clipHalf`); a shape
poking past the trimmed silhouette would paint outside the body, which `pw_bodymapfemale` catches at
pixel level. Result: **74 front / 52 back region subpaths against the male's 72 / 54.**
**★★ AND THE ONE THING THE LANDMARK FIT CANNOT ABSORB IS ARM SPAN.** Anchored on deltoid top +
ground line (the two landmarks both figures really share — see the entry below for why matching
bounding boxes is wrong when one figure has no head), she comes out **5.6% wider than the male and
9px past the tightest viewBox the app draws her in**, so she would be CLIPPED ON DEVICE. Every
obvious fix is wrong: scaling down breaks the shoulder→feet match the guard asserts to 3%, and
squeezing x distorts every muscle. So **the arms come IN** — a y-dependent map that leaves the torso
identical, compresses only the EMPTY GAP between torso and arm, and translates the arm rigidly. No
muscle shape is deformed, and **the shift self-ramps to zero at the shoulder because that is where
the gap closes**, so there is no seam to tune. Same conclusion the redraw reached independently
("armspan:hip 1.40 → 1.14 is the number that actually changed the read").
**Region assignment was READ OFF AN INDEXED RENDER, not guessed** — every shape numbered and
screenshotted, then bands written to match. That is also how a wrong assumption got caught: the
male's back **Traps is the big upper-back kite**, and it only *looked* like Lats owned the upper back
because Lats paints over it in a full render. Rendering each male region ALONE settled it in one
screenshot. Two other calls worth keeping: the male's "Obliques" are the serratus digitations
flanking the abs (so the female's are too), and the torso column below the pubis is
adductor/pectineus — leg movers, so Quads, since the app has no Adductors region and the male art
simply leaves that area grey.
**Measured outcomes: ground line 0.00 off, shoulder→feet 0.00%, 0.00% region ink outside the
silhouette on all 18 regions, and the data is SMALLER — 47.6k path chars against the drawn map's
78.8k** for far more detail, because the artist's Béziers are more efficient than generated splines.
`build/bodymap/kit.mjs` (the drawing kit) is deleted; nothing uses it.
**★ AND THE SAME PASS FOUND A REAL SHIPPED BUG THE FUSE-STROKE CONSOLIDATION MISSED.**
`WrappedModal.jsx:33` — the **shared story-card SVG builder** — still hardcoded `stroke-width="19"`,
the old `BODY_FUSE`, while every other site had moved to 8. The file *imports* `BODY_FUSE` and uses
it correctly 185 lines lower. So the card people actually post to Instagram still drew the body with
the exact stroke that welds the arms to the torso — the bug Mo reported on device and that was
believed fixed everywhere. **Nothing in the battery can see it**, because that card is rasterised
into a share image. Third instance of one-fix-didn't-get-copied inside a single file; the cheap
check is `grep -rn 'stroke-width="19"' src/` after any consolidation, which now returns 0.

## (SUPERSEDED Sep 8 by the entry above — the drawn map was replaced by the licensed vectors.
## Kept for the trace-vs-redraw reasoning, which is what makes the entry above's conclusion honest.)
## ★★★ THE FEMALE MAP IS DRAWN NOW, AND A TRACE COULD NEVER HAVE GOT THERE (Sep 8)
Mo, of the declawed trace: "Still needs a lot more work, doesn't look right... take your time to
redraw and make it right", plus "give female shoulders a lil trimmed down to match males". His call
between fixing the trace and starting over was **draw from scratch**, and he was right for a reason
the previous three rounds kept demonstrating: **a warp changes proportions and a declaw removes
barbs, but neither can change what the ARTWORK DEPICTS.** The reference is 360x224, so a female arm
is ~10 source px wide and each muscle in it is a 3-4 px sliver; marching squares around a sliver
that thin produces hairline needles no matter how it is post-processed, and reshaping a bodybuilder
écorché leaves you with a bodybuilder écorché.
**IT IS GENERATED, NOT HAND-AUTHORED** — `build/bodymap/gen.mjs` + `kit.mjs`, committed with a
README **because a data file whose generator lives only in a scratchpad can only be hand-edited
after the next container recycle**, which is exactly how the geometry it guarantees would drift.
(The battery itself was lost that way once.) Verified rather than assumed: the committed generator
reproduces the shipped `BODYMAP_FEMALE` byte-for-byte.
**★ THE PROPERTY THE GUARD RESTS ON IS STRUCTURAL: `_body` IS THE CONCATENATION OF THE VERY SUBPATH
STRINGS THE REGIONS ARE MADE OF**, plus fillers (neck, clavicle, linea alba, armpit, elbow, wrist,
pelvis, kneecap, ankle; back: scapula, spine, sacrum, popliteal, soleus). So a region cannot sit
outside the silhouette — registration holds BY CONSTRUCTION rather than by care, and
`sim_bodymapfemale` asserts it as a literal substring test. Note it is a **FEMALE-ONLY** property:
the male map does not have it (0 of 9 non-Traps regions match), which is why the guard is named for
this map rather than for both.
**★★ AND THE SIZE LESSON FROM THE TRACE STILL HOLDS AND IS NOW ENFORCED BY THE GENERATOR: FIT ON
LANDMARKS THE TWO FIGURES ACTUALLY SHARE, NEVER ON OUTER EXTENT.** This figure has no head, so
matching bounding boxes puts her shoulders where the male's neck is and stretches the body to fill
the gap. Deltoid top + ground line, scaled UNIFORMLY: shoulder->feet is +0.06% front / 0.00% back,
and the back view is the front's own frame under ONE similarity so the two views cannot drift apart.
**★★★ THE ROUND THAT MATTERED WAS ROUND 2, AND WHAT DROVE IT WAS A SIDE-BY-SIDE CROP.** Round 1
passed every numeric pin and still looked wrong; judging it against the male from memory would have
produced adjectives. Cropping the agent's own 4-up into `male front | female front` and
`male back | female back` at identical scale made all five defects nameable in one look, and every
one was fixed in a single round: the back lats were a **SHIELD** (a solid diamond with no lateral
extent — a back's silhouette IS the flare out to the armpit and the taper in to the waist), the
glutes were two near-perfect **CIRCLES** (larger than the male's is correct and should stay; the
circle was the cartoon tell), the front traps were a horizontal **BAR** reading as a yoke instead of
a V, the pecs stopped short of the delts leaving a grey channel so they read detached, and the neck
was a domed rounded rectangle reading as a headless mannequin post. **The general rule: when a
redraw "doesn't look right", crop it beside the thing it should resemble at the SAME scale before
saying anything — the palm's lesson (ask for a reference picture) reached from the other direction.**
**What that also settled: "trim the shoulders to match the males" was NOT a span problem.** Measured
first, the female delt span was already narrower in absolute terms (0.277 of body height vs the
male's 0.328), so widening or narrowing would have done nothing — it was deltoid MASS AND SHAPE, and
the answer was an ovoid cap sloping down into the bicep rather than a domed ball. Measure before
agreeing OR disagreeing with a shape complaint.
**Verified IN PLACE, which the drawing agent explicitly could not do**: `sim_bodymapfemale` and
`pw_bodymapfemale` both green against the real `src/bodyMapData.js` (0.00% of every region's ink
outside its silhouette, all four maps), plus the whole battery — and then RENDERED THROUGH THE REAL
APP on the profile screen at 428x926 in both themes with a fixture training every group, because the
guards prove the geometry and only the screen proves it looks right.
**Honest limits, so they are not rediscovered as bugs:** detail is deliberately below the male's
écorché (2 forearm strips per arm vs 3, 3 quad heads vs 6, 2 calf pieces vs 5) — adding striation is
a data edit in `gen.mjs`, not a redraw. And in the armpit band right under the rear delt (back
y 96-102) the arm/torso channel is 5.7-9.7 rather than the 12+ it holds everywhere else: that is the
direct cost of making the lat flare to the armpit, which is where the muscle actually inserts, and
the male's own channel there is 2.3-10.

## ★★ THE ARMS WERE WELDED TO THE TORSO BY ONE STROKE WIDTH, AND THE BICEPS WERE NEEDLES (Sep 8)
Mo, from his phone, two messages: "fix the female forearm/bicep and have a lil white between body
and arm because it looks better", then "the female biceps are pointy, need to look more like the
male". Two different causes; both measured before either was touched.
- **★ `_body` IS DRAWN WITH A FAT HALF-OPACITY "FUSE" STROKE, AND AT 19 UNITS IT CLOSED THE ARM.**
  The stroke exists because the art is "floating islands" — it welds the components into one
  silhouette. But a 19-unit stroke grows every edge by 9.5, so it CLOSES any channel narrower than
  19u, and the arm/torso channel measures **~12u on the female map, ~15u on the male**. Both figures
  therefore rendered with the arms fused to the torso and the forearm/bicep with no readable
  outline — which is what Mo was looking at. **`BODY_FUSE = 8` now, and 8 is a measured floor, not
  a taste pick**: rendered at 19/12/10/8/6/5/0 and looked at, the MALE LOWER LEGS stop being
  bridged below ~8 and break into floating slivers — the exact failure the stroke exists to
  prevent. 8 opens the channel on both sexes and keeps the legs. It was **four hardcoded 19s** (two
  in `BodyMap`, the Wrapped card, and `WrappedModal`'s own copy); one exported constant now, since
  that is the duplicated-constant class this file keeps paying for.
- **★★ "POINTY" WAS A NEEDLE, AND SMOOTHING IS THE WRONG TOOL FOR A NEEDLE — MEASURED TWICE.**
  Quantified rather than eyeballed: on the MALE map no arm-muscle outline has an interior corner
  under 45 degrees (sharpest **92-111**), while the traced female had **7, 9, 15 and 16 degree**
  spikes. Cause is resolution, not the tracer — the reference is 360x224, so a female arm is ~10
  source px wide and each muscle in it is a 3-4 px sliver, and marching squares around a sliver
  that thin yields hairline barbs. **The first fix was a wider moving average (`ARM_SMOOTH: 9`) and
  it FAILED, which is the useful half**: a needle is not a high-frequency wiggle, so averaging
  shortens it without widening it — spikes came back at 2/15/17/28 deg, one WORSE than before.
  What works is `declaw()`: iteratively drop the sharpest vertex while any interior angle is under
  `ARM_MIN_ANGLE` (50), run on the SIMPLIFIED polygon — on the dense outline every angle is ~180
  deg, so nothing there can see a needle. Front bicep went **15 deg -> 121 deg**. Floored at 45% of
  the original vertices so it can blunt a barb and never dissolve a muscle.
- **Both changes are safe by CONSTRUCTION, and that is why the guards stayed green**: `_body` is the
  UNION of the same components the regions are built from, so declawing a region declaws the
  silhouette with it and registration cannot drift. `sim_bodymapfemale` (shoulder->feet 0.0%,
  every subpath verbatim in `_body`) and `pw_bodymapfemale` (0.00% of every region's ink outside
  its silhouette, both sexes both views) both pass unchanged.
- **Honest limit, worth not re-litigating:** the female arm muscles stay SLIMMER and chunkier than
  the male's elongated leaves. That is inherited from the reference's own resolution and cannot be
  traced out of it; the declaw removes the barbs, it does not redraw the anatomy. The back triceps
  still carry a thin sliver. If this is reopened, the lever is the source art, not the tracer.

## ★★★ THE FEMALE MAP IS NOW A TRACE OF LICENSED ART — AND "SAME SIZE" WAS THE HARD PART (Sep 8)
Mo supplied reference artwork (a female muscle figure, front and back) and asked to use it. He
confirmed he is licensed for it but holds only a 360x224 JPG, not the vector original.
**Feasibility was measured before anyone was committed to the work**, and the art cooperated: it is
flat 2-tone, and because each muscle is drawn separated by LIGHT GAPS every muscle is already its
own connected component, with left/right pairs coming out as matching areas. So segmentation is
mechanical — threshold, connected components, marching-squares outline, group components into the
10 named regions by position, union for `_body`. **SUPERSEDED Sep 8 — the map is DRAWN now (see
the entry above) and `build/bodymap_trace.mjs` IS DELETED**, deliberately rather than left lying
around: it carried a `--write` flag that rewrote `BODYMAP_FEMALE` in place, so running it today
would silently replace the drawn map with a trace. `build/bodymap/gen.mjs` is the generator and
**`ref.jpg` is deliberately NOT in the repo** — the repo is public and the art is licensed for the
app, not for redistribution. Mo holds the file; the generator takes its path as an argument.
**★ WHY A TRACE AND NOT MORE WARPING: a warp cannot change the DRAWING.** The previous entry's
honest limit was that reshaping still left a bodybuilder écorché — the pec slabs, the six-pack and
the striations ARE the artwork. The trace replaces them. What it costs is proportion: the reference
is a broad-shouldered fitness figure, front shoulder:hip 1.31 — the same as the male — so the pure
trace read androgynous and a mild proportion tune rides on top of it.
**★★ AND THE FINDING WORTH THE WHOLE ENTRY: "THE SAME HEIGHT" IS NOT "THE SAME SIZE" WHEN ONE
FIGURE IS MISSING A BODY PART.** The first fit matched the female's y-extent to the male's, which
measured perfectly — 0.0% height difference, feet aligned, 16-23% narrower — and Mo said it still
"feels alooot bigger". He was right and the reason is anatomical: the male's traps rise to the base
of the skull (26.6 units of neck above his deltoids on the back), while the reference's back figure
had its HEAD CUT OFF by the image edge, so the female has 2.9. Matching outer extents therefore put
her SHOULDERS where his NECK is and stretched the body to fill the gap. Measured shoulder-top to
feet — the actual body — she was **+3.1% front and +7.4% back** while every extent check passed.
**The fix is to anchor on landmarks both figures really share**: the deltoid top and the ground
line. Both views now scale UNIFORMLY (never y-only — that would fix the height and stretch the
figure horizontally against it, and this repo's rule is that the female map scales uniformly to
preserve anatomy) so shoulder->feet equals the male's exactly. The empty band left above her
shoulders is the neck she does not have, and leaving it empty is precisely what keeps the two
BODIES the same size.
**The general rule: a bounding box cannot tell you what is IN it.** Before pinning two figures to
each other, check they contain the same parts — otherwise "same extent" silently means "different
body". `sim_bodymapfemale` now asserts shoulder->feet within 3%, a shared ground line, and
female-no-wider-than-male, instead of the extent equality it shipped with. Red-proofed against the
REAL bug by restoring the old fit: it fails naming exactly the 7.4% Mo felt, and exits 1.
**Hands: removed, to match the male.** The reference draws splayed hands with fingers; the male's
arm tapers to a point at the wrist. The hand components also got assigned to the FOREARMS region,
so the orange muscle ran into the fingers — that was Mo's "fix the forearm", and it was the same
defect. Because `_body` is the UNION of every assigned component, **dropping an id from its region
removes it from the silhouette too**, so this was one deletion rather than a region edit plus a
separate silhouette edit. Identified by geometry, not by eye: the hand components sit below the
forearm (source y 87-111 vs 52-86) and further from the centre line.
**Guards (both need `git add -f`):** `sim_bodymapfemale` (no browser — keys, bounds, the size pins
above, and every female region subpath occurring VERBATIM in `_body`, which is the structural form
of registration) and `pw_bodymapfemale` (canvas — every region's ink inside its own `_body`, both
sexes both views, plus an area floor). The warp-era guards were DELETED rather than weakened: they
asserted `female == warp(male)`, false by design once the map is a trace. **Red-proofed by me, not
just by the agent that wrote them** — and one of my own red-proofs was too weak first: nudging a
single point 4 units left the region inside the torso and neither guard moved. Shifting the WHOLE
region 30 units fails at 20.65%. *A red-proof that does not reach the failure mode proves nothing
about the guard.*
**Pre-existing find, not touched:** the MALE front hand reaches x=210.5, inside the profile
screen's box (48..216) but outside `WrappedModal`'s front box (46..206) — the male is clipped by
~4.5 units in Wrapped today. The "front widened" fix never reached Wrapped.

## ★★★ THE FEMALE BODY MAP WAS THE MALE ONE SQUEEZED SIDEWAYS, AND THE OBVIOUS FIX WAS THE WRONG ONE (Sep 8)
Mo: "the female body map needs to look more female", and to use Fable 5.1 for it. Both halves of
that were right — the diagnosis was measurable and the redraw needed the render-look-redraw loop
that only a fresh context has the patience for (the palm precedent).
**What it actually was:** every one of the 20 `BODYMAP_FEMALE` paths had a y-extent **identical to
the male's** — zero vertical change — with widths multiplied by ~0.70-0.94 depending on region. So
"female" had been implemented as "narrower man", écorché and all: same square pec slabs, same
six-pack, same serratus striations.
**★★ AND MY OWN DIAGNOSIS OF *WHY* IT READ MALE WAS WRONG, WHICH IS THE FINDING WORTH KEEPING.**
I briefed the agent that shoulder:hip is the dominant cue and that the old female was far from the
1.0-1.15 female range. Measured, the OLD female was **already at 1.02 front / 1.06 back** by the
same method that scores the male 1.31 — and still read unmistakably male. What carried the male
read was the **OUTER CONTOUR, not the torso**: the arms hang at the sides and the fists sat ~40
units outside the hips (arm span 1.40x hip, the widest point of the whole figure), so the outline
was a RECTANGLE regardless of what the torso underneath was doing, with the waist hidden behind the
arms. **Widening the pelvis alone would not have worked.** The arms had to come IN, and because the
torso-arm gap is only 13-22 units they had to be slimmed to fit. Armspan:hip 1.40 -> 1.14 is the
number that actually changed the read; shoulder:hip 1.02 -> 0.94 is almost cosmetic beside it.
**The generalisable rule: for a silhouette, measure the CONTOUR the eye actually traces, not the
anatomy you think it is looking at.** A torso ratio hidden behind limbs explains nothing.
**★ THE IMPLEMENTATION IS ONE SHARED TRANSFORM, WHICH IS WHAT KEEPS REGISTRATION.** The nine muscle
regions are drawn OVER `_body` and coloured at runtime, so a reshaped body with unmoved overlays
paints muscle colour outside the outline. Rather than hand-editing 20 paths, the female map is now
purely `warp(BODYMAP_MALE)`: one y-dependent, three-zone horizontal map (torso scaled about the
centre line / the gap to the hanging arm / the arm itself), applied identically to all 10 paths in
a view, continuous with every slope > 0 so nothing can cross or overlap. **Registration then holds
by CONSTRUCTION rather than by care** — measured at 0.00% of each region's ink outside its own
`_body`, all 18 regions, red-proofed (a 3-unit Chest shift reads 1.94%). No path was hand-edited.
**Guard: `sim_bodymapwarp` + the generator `build/bodymap_female_warp.mjs`.** The guard re-derives
the female map from the CURRENT male and asserts byte-identity, so the two can never drift; it also
pins every path inside the viewBoxes the app draws it in (front 48..206 — WrappedModal's box is
tighter than the profile's, so check both — back 26..186) and pins the y-extent to the male's.
Red-proofed independently of the agent that wrote it: a +3 nudge on one Glutes coordinate fails
`back/Glutes` AND **exits 1** — that second half matters, because a guard that prints FAIL while
exiting 0 is invisible to `run_sims`. Both files are in the gitignored `build/` and need `git add -f`.
**Honest limit, stated rather than papered over:** a warp cannot change the DRAWING. With every
region lit it is still recognisably a bodybuilder écorché wearing female proportions — the pec
slabs, the six-pack and the striations are the artwork itself. A chest-rounding y-bump was tried
and dropped (invisible at 5 units, deforms the abs at more). The waist:hip of 0.55 is deliberately
exaggerated to beat that drawing; if it ever reads cartoonish the knob is `st` at y 128-162 in the
profile, not a new path.
**Measurement method note, because two earlier attempts were both wrong:** `isPointInFill` on this
path is unreliable — the écorché splits a row into 5-14 islands, so "the run containing the centre"
returns a muscle fibre, not the body. Rasterise via canvas `Path2D` with a closing stroke that
approximates the app's own halo, scan pixel rows, and DRAW the landmark rows onto the image so the
numbers can be checked against the picture. And do not compare against textbook anatomy tables: the
halo adds ~12 units to every width and compresses all ratios toward 1, so the only valid reference
is the MALE measured the same way.

## ★★ The corner branch at 1.5x: the tab row stopped being the binding constraint (Sep 8)
Mo: the Fall and Spring branches "need to be about 50% bigger", and the Summer palm "20% more see
through". The palm was one number (0.36 -> 0.29). The branch took four attempts, and every wrong one
is a variation on the same documented rule.
**★ AT 345x236 THE BINDING ELEMENT IS THE SESHD WORDMARK, NOT THE TAB ROW.** Every previous size
bump was tuned against the tab row at a fixed y 43. The branch grows DOWN-RIGHT, so this bump pushed
its LEAVES across the header instead: measured, a leaf at x 98-125 against a wordmark at x 54-119.
The previous size only ever worked because its leaves happened to land PAST the wordmark's right
edge — an accident nobody had written down, and the property that actually had to be preserved.
**Two fixes were tried and measured before the third worked**, which is worth keeping because both
are the obvious move: **UP** (-96 -> -123) cleared the wordmark and left the branch essentially
invisible (fall ink bottom 8.2), and on a device with a 59pt inset the whole thing sits behind the
status bar, because the decor layer is pinned to the VIEWPORT while the header moves down. **LEFT**
cannot work at all: the logo and the wordmark occupy x 14-119 with no gap to drop a leaf into.
**RIGHT is the answer** (-57 -> -27), which puts both leaf clusters at x 128-199 — clear of the
wordmark and well short of the chat icon at ~340.
**★★ AND THE TWO THEMES NEEDED DIFFERENT OFFSETS, WHICH ONE SHARED NUMBER CANNOT EXPRESS.** They
share one bough and differ only in what hangs off it, so a single `top` had always been right —
until the size made the difference matter. Spring's blossoms sit at viewBox y 58-72 where Fall's
leaves sit higher, so at a shared -96 Fall was clean and a Spring blossom landed on the **"S"**
(measured: blossom x 48-60 y 20-31). Spring rides 15px higher (`blossom ? -111 : -96`) so its two
low-left blossoms clear the wordmark's TOP instead; its ink still ends at 38.7, above the tab row.
**Do not collapse that back to one number.**
**Method note: env()=0 is the pessimistic case for the TAB ROW and NOT for the header.** A real
inset pushes the tab row down while the decor stays put, so a Chromium-clean tab row is clean
everywhere — but the same inset also moves the wordmark down and out from under a branch that was
tuned to sit above it, which is why "up" looked right in Chromium and measured wrong on a simulated
device. **Check which direction the inset moves the thing you are avoiding before deciding whether
Chromium is the worst case.** Emulated by setting the top bar's real padding formula at inset 59
and re-shooting; that is the cheap stand-in for a device this repo cannot run.
Final measurements at 428x926, env()=0: fall ink bottom 35.2 / spring 38.7 against a tab row at 43,
and both wordmarks fully legible in a 3x header crop. Verified by LOOKING at the crop, which is what
caught the blossom on the "S" after the numbers said the tab row was fine.

## ★★ Themes phase 4: the four seasons, and a comment that shipped on screen (Aug 30)
Mo, after Halloween: *"make a winter, summer, maybe a fall and spring themed too."* Nine themes
now — Light / Arctic / Dark / Midnight, then a **SEASONAL** group of Spring / Summer / Fall /
Winter / Halloween, each with its own `decor` kind.
**Two lights and two darks on purpose.** Four light seasonals would all read as the same theme with
the hue nudged, which is the "palette that encodes nothing" problem arriving from a new direction.
Spring is blossom PINK, not spring green — green is both the light theme's accent family and a
semantic colour, so a green accent would collide twice; nothing else in the set is pink, which is
what makes it recognisable at a glance. Summer is sand + sea TEAL (the only teal). Fall's accent is
burnt sienna and **not amber, because amber lands on `gold`, which is the PR colour** — that is
precisely the `GROUP_COLOR.Legs` mistake (an accent baked into a semantic slot), avoided this time
by checking first. Fall and Halloween are the closest pair on accent and are separated by their
NEUTRALS: espresso-brown blacks versus purple blacks. Winter and Midnight are the closest pair on
accent too — pale ice versus saturated blue — and Winter's neutrals are deliberately a LIGHTER
slate so the two do not collapse into each other. All four measured before shipping; `sim_a11y`
sweeps every registered theme automatically, so a palette that fails contrast cannot ship green.
**★ A `//` COMMENT IN JSX CHILD POSITION IS TEXT, AND IT SHIPPED ON SCREEN.** Wrapping each picker
row in a `<Fragment>` (needed for the SEASONAL heading) moved a normal JS comment from *before* the
returned element into *children* position — so the live picker rendered four copies of
"// data-theme-option is the selector contract…" as body copy. **The entire battery stayed green**,
because every check in `pw_themes` selects on `data-theme-option` rather than on text. Found by
looking at a screenshot. `pw_themes` 2h now asserts no `//`, `/*` or `data-theme-option` appears in
the picker's rendered text (red-proofed by reinstating one). **When you wrap an element in a
Fragment or a conditional, re-read every comment that was sitting above it.**
**★ AND THE FIRST WINTER SCREENSHOT WAS ELEVEN SNOWFLAKES IN A TIDY ROW ACROSS THE HEADER.** A CSS
animation applies NO style before it starts, so with a positive `animation-delay` every not-yet-
started ornament sat at its un-animated resting position — `top:0`, full opacity — until its turn
came. Two fixes, and both are worth knowing: an inline `opacity:0` governs the gap (an animation
outranks inline style once it runs, so it only ever applies before), and the delays are **negative**,
which starts each ornament partway through its own cycle and distributes them down the screen
immediately instead of after a minute of waiting.
**Per-shape sizing, because a glyph's readable size depends on how it is drawn.** Snow is
line-drawn and reads fine at 9px; a FILLED leaf at 9px is a brown dot, which is exactly what the
first Fall screenshot showed. Leaves are 15-25px at higher alpha in three tones (seven identical
brown glyphs read as debris, not autumn), petals 13-21px. The petal path had to change too — the
first cut was a rounded ellipse and seven pink pills falling past the screen is not an association
this app wants; it is a teardrop now, and the leaf is lanceolate with a midrib rather than the blob
that rendered as an acorn.
**The mechanism is shared, not copied.** Snow, petals and leaves are ONE `Faller` with a different
glyph — the N-copies-drift rule applied to decoration. It is **three nested nodes on purpose**: a
single element cannot run a fall, a sway and a spin at once because all three write `transform`.
Outer falls, middle sways, inner spins. Summer gets a corner sun and rising motes instead: nothing
falls in summer, and inventing a glyph to fill the slot is how a set of themes stops meaning
anything.
**`impeccable detect` was re-run at Mo's request and is CLEAN** — the same 15 findings as before,
nothing new from the decor layer (it is transform/opacity only, which is what the detector wants).
Both `transition: height` hits are already-justified and should stay: one is a bar-chart column
that animates once on mount (its own comment says why the transform rule does not apply), the other
is the pull-to-refresh snap-back, which is `none` while the finger is down.
Sims: `pw_themes` 2e-2h (nine rows, the SEASONAL heading, no leaked comment) and 4i (each seasonal
theme renders its OWN kind with real ornaments and stays pointer-transparent — a theme whose decor
silently renders nothing is the `showGroupShare` "capability built, call site never wired" shape).
Red-proofed individually.
**Still not done, same list as phase 3:** the other four `GROUP_COLOR` hues measure 1.8-2.8:1 on the
light themes; the strength ladder's `Advanced` is the volt accent literally; `emptyMuscleCol` and
the silhouette's `bodyCol` key on `isDark` rather than the palette, so they are neutral greys on
every non-grey theme rather than tuned to it. Nine themes makes that last one more visible than it
was with two.

## ★★★ THE NINE-THEME AUDIT: `isDark` WAS A PROXY FOR A COLOUR PROPERTY, AND PROXIES BREAK (Aug 30)
Two cold-context Fable audits of the three theme commits, split so they could not overlap (palettes
+ picker + guards / the decor layer). The decor half found **no confirmed user-facing defect** —
it drove a 924-point `elementFromPoint` grid across three screens including a live workout, probed
the live position of every falling ornament mid-flight, and built the full z-index inventory to
check the 70 < 150 < 300 claim rather than taking the four numbers I quoted from memory. The
palette half found the real one.
**★★ `C.isDark ? C.onAccent : C.text` USED `isDark` AS A STAND-IN FOR "IS THIS THEME'S ACCENT
LIGHT?", WHICH WAS TRUE FOR TWO THEMES AND FALSE THE MOMENT A LIGHT THEME SHIPPED A DARK ACCENT.**
Nine sites, all real content on an accent fill: avatar initials everywhere (feed, comments,
activity, the 88px profile disc), the ONE REP MAX hero slab, the story-viewer's no-photo fallback,
the 11px how-to step badges, the avatar-edit "+". Measured on the shipped build and confirmed
independently by rendering each theme and reading the computed colour: **Arctic 3.08:1, Spring
2.64:1, Summer 2.75:1** — under the 4.5:1 text floor, and under even the 3:1 graphical floor on two
of them, so the "+" badge and the avatar initials effectively vanished. Each of those palettes
**already declared a white scoring above 5:1** and the idiom never looked at it.
**The fix is a token, not a smarter conditional: `accentFillInk`, declared per palette.** It could
NOT be solved by repurposing `onAccent`, and that was checked rather than assumed — `onAccent` is
also the ink on `C.green` (the done-tick) and `C.accent2` (the PR tag) and is correct there on all
nine themes (5.0-10.1:1); no single value clears both the light theme's mid-lime accent and its
deep green. Two questions, two tokens. After: 5.28 / 5.66 / 5.59, with light, dark and fall
byte-identical to before.
**Why nothing caught it, and what does now.** `sim_a11y` swept tokens against `bg` and `surface`
only — it has never been able to see content painted on a coloured FILL — and
`sim_accentbutton`'s header **blesses this exact idiom as the fix** for an older bug. New
`FILL_PAIRS` section in `sim_a11y`: every ink checked against the fill it is actually painted on
(`accentFillInk`/`accent`, `onAccent`/`green`, `onAccent`/`accent2`, `onPrimary`/`primary`) for
every registered theme. Red-proofed at exactly the 3.08:1 the audit measured.
**★ AND THE NEW GUARD FOUND A TENTH DEFECT ON ITS FIRST RUN THAT NEITHER AUDIT REPORTED:** Fall's
PR tag at **4.29:1** (`onAccent` on `accent2`). Lifted `accent2` #c8532e → #cf5a33. Second time a
guard has paid for itself the moment it was widened (the SVG `font-size` sweep was the first).
**★ `ACCENT_ON_SLAB = THEMES.dark.accent` PUT VOLT LIME ON THE REST TIMER OF EVERY THEME.** The
GROUP_COLOR.Legs shape again — one theme's accent baked in as a module constant for all of them —
on the element you stare at through every rest period of every workout, including Midnight, whose
entire stated purpose is that there is no lime. Contrast was never the issue (the slab is
near-black on every theme); brand coherence was. Retired in favour of a per-palette `accentSlab`.
Its guard **parses the two slab fills out of App.jsx** rather than keeping its own copy — a guard
that hardcodes the value under test is testing its copy — and throws loudly if that line changes
shape.
**Decor items from the other half, all fixed:** `@keyframes seshd-spin` was defined twice (the
decor layer's copy and the global stylesheet's, which `LoadingSpinner` uses) — byte-identical
today, but the decor copy is portaled to body and wins the cascade, so a later edit to either
would have changed the loading spinner **depending on which theme was active**; renamed
`seshd-decor-spin`. `pw_themes` 4g probed a single point (fine for the container losing
`pointerEvents`, blind to one child flipped to `auto`) — it sweeps a grid now and asserts the
property on every descendant. `4i`'s `kids >= 5` counted the `<style>` tag; it filters it out and
applies the full portal/z/pointer contract to all four seasonal kinds, not just Halloween.
**Verified clean and not to be re-litigated** (from the audits, independently measured): every
other contrast pair on all nine themes including `overlayEdge` against 0.6 *and* 0.7 scrims; theme
persistence through `_lastSettingsEditAt` with the base key correctly ordered ABOVE the recent
spread (the `bodyType` bug is not repeated); an unknown theme key driven from both localStorage
and the server row renders on the fallback with no error boundary; the decor layer does not remount
when re-rendered, so ornaments never re-randomise mid-session; reduced motion yields clean absence
rather than a parked row.
**Known and deliberately left:** reduced-motion users get no seasonal ornaments at all (making them
visible-but-static needs per-ornament static placement, since with the animation off every resting
position collapses to the top of the screen — the exact ugly row the negative delays fixed).
GROUP_COLOR's other four hues still measure 1.67-2.65:1 on the white card, now across four light
themes rather than one. The strength ladder's `Advanced` is still literal volt on every dark theme.

## ★★ The cross-theme colour pass (Aug 31) — a Fable review, and the guard that keeps finding things
Mo: "For all themes see if there's anything we can do better color wise", plus more decor per
season, a pumpkin on the landing buttons, and "the snow flakes don't look that great".
**★ `isDark` IS STILL THE DOMINANT COLOUR BUG, AND IT NOW HAS A THIRD SHAPE.** First it was a proxy
for "is the accent light?" (the `accentFillInk` scar). Then a module constant pinned to one theme's
accent (`ACCENT_ON_SLAB`, `GROUP_COLOR.Legs`). This pass found the rest of the family:
  * **`#ef4444` as destructive TEXT at ~12 sites** — Sign Out, Delete account, Remove, Clear all,
    the plate-calculator error, the "Remove exercise" row. Measured 3.38-3.76:1 on every light
    theme and 4.11-4.42:1 on Winter/Fall, against a `C.red` that clears 4.96-6.30 on all nine.
    The token existed the whole time; these sites never went through it.
  * **`C.danger || "#ef4444"`** — **`C.danger` exists in NO theme**, so the fallback always won. A
    dead token name is worse than a literal because it reads as intentional.
  * **the fresh-post "Now" indicator at `#22c55e`: 2.28:1** on every light theme, the worst text
    failure in the sweep.
  * **the streak badge, white on a hardcoded orange-500: 2.80:1 on all nine.** `C.orange` is dark
    on every light palette and light on every dark one, so `C.onAccent` is its exact complement —
    the same pairing the done-tick already uses on `C.green`. Now in `sim_a11y`'s FILL_PAIRS.
  * **the story ring, `linear-gradient(#d9ff4d,#a3e635,#4d7c0f)`** — the dark theme's accent family
    baked in, so the feed's story rings were LIME on Midnight, whose blurb is literally "no lime".
    `C.accent`→`C.accent2` now, which is near-identical on light and correct everywhere else.
  * **`LEVEL_COLOR.Advanced` was BYTE-IDENTICAL to the dark accent**, so a ladder position rendered
    in the colour this app reserves for things you earned. Lime-400 keeps the ramp, breaks the tie.
  * **the cold-slate chip family** (`isDark?"#1e1e1e":"#F1F5F9"`, six sites) — a blue slate on the
    WARM Light and Summer canvases, and 1.00-1.08:1 against Fall's espresso surface, where the chip
    simply vanished. `C.divider` is that role on every palette.
**★ `GROUP_COLOR` NEEDED A LIGHT SPLIT, WHICH `LEVEL_COLOR` HAS HAD ALL ALONG.** Measured on a white
card: Core 1.67, Pull 1.92, Push 2.54, Cardio 2.65 — all under the 3:1 graphical floor, now facing
FOUR light themes instead of one. The bars are labelled so nothing was unreadable, but a bar you
cannot see encodes nothing. Split per theme; Legs clears on both and is shared.
**★ THE BODY SILHOUETTE'S GREYS ARE DERIVED NOW, NOT KEYED ON `isDark`.** Two fixed literals left a
neutral-grey body on Midnight's blue-black, Fall's espresso, Winter's slate and Halloween's purple —
the largest shape on the profile screen, belonging to no theme. `bodyGreys(C)` mixes each palette's
own `bg` toward its own `text` (0.24/0.33 dark, 0.18/0.29 light) and reproduces the exact
relationships the literals encoded on all nine — **including themes that do not exist yet, which is
the whole reason to derive rather than hand-author nine more pairs.** `sim_a11y` parses the two
fractions OUT of App.jsx rather than keeping its own copy.
**★ SPRING WAS THE WEAKEST THEME AND IT WAS MEASURABLE.** Its canvas had a channel spread of 6
(light 3, arctic 13, summer 19), so "pale green-white, like new growth" rendered as the Light theme
with a pink accent bolted on — exactly the failure the Arctic note names. Spread is 11 now and the
borders and dividers carry it too. **The hue has to live in ALL the neutrals or it is a tinted
background, not a themed app.**
**Decor: every season got the three-part shape Halloween proved out** — something fixed at an edge,
something falling, something with its own motion. Winter icicles + snow + twinkles, Spring a blossom
branch + petals + butterflies, Fall a bare branch + leaves + leaves skittering along the bottom,
Summer a turning sun + clouds + motes. **The snowflake was redrawn**: the first was three crossed
lines with four stubs and read as an asterisk at any size; it is a six-arm dendrite now, drawn once
and rotated so all six arms are identical by construction.
**Four ornament placement bugs, all found by rendering and MEASURING rather than reading:** the
icicles covered 192px of a 428px screen; the corner branch sat on the Workout/Exercises/History tab
labels; the sun rays were twelve solid yellow wedges over the Quick Start card rather than glare;
and a cloud sailed across the "Start your first program" heading at 72% white. **Decoration that
makes copy unreadable is the one thing this layer must never do.**
**Seasonal MARKS** (pumpkin/snowflake/blossom/sun/leaf) on Quick Start, Friends Activity and Groups
— a separate mechanism from the ambient layer, because decor floats over the whole app and belongs
to nobody while a mark is part of a specific card. It reads the theme off **`C.id`**, which is why
every palette now carries its own id: the Discover tiles never see `store`. Mo tuned it twice from
screenshots — inline beside the chevron rather than pinned to the corner, then much larger, tilted
and well under half opacity. `MARK_TILT` is per kind: a leaf or blossom reads right at an angle, a
tilted pumpkin looks like it fell over, and a sun or six-fold snowflake is radially symmetric so
rotating either changes nothing but the bounding box.
**★ AND THE SCAR OF THE SESSION: I READ A PER-FILE `PASS` AS THE OVERALL RESULT.** `node
build/sim_undef.mjs | tail -2` printed "PASS src/engine/workout.js" and I took it for a clean run.
The actual verdict line was two lines further down and said FAIL: threading the accent into
`Confetti` had introduced a bare `C` in a component that never receives one — a live ReferenceError
on every PR. It cost a full 43-failure battery run to surface. **`tail` on a guard's output is the
same mistake as gating on a piped exit code; read the verdict line, not the last line.**
**Still open, unchanged:** `MUSCLE_STRIPE_INK`'s five light values clear 3:1 on Arctic with almost
no margin (3.03-3.17) — deepening Arctic's `bg` would put them under first. ConfirmHost's white on
`#ef4444` (3.76:1) stays as its own comment documents. The muscle-icon tiles are baked base64 art
and render the same purple figure on all nine themes.

## The seasonal marks became per-BUTTON, and Summer had been toned into invisibility (Aug 31)
Mo, from a device screenshot: the pumpkin is too small ("closer to double"), give every button a
different thing on every theme, Winter's Quick Start should be a snowman, Summer's decor can't be
seen at all, and Fall/Spring's branch should be bigger.
**★ A GLYPH THAT DOES NOT FILL ITS OWN VIEWBOX RENDERS SMALLER THAN THE `size` YOU SET, AND THAT IS
HALF OF "TOO SMALL".** The pumpkin's art occupied ~60% of its 24-unit box, so at `size` 46 the
pumpkin itself was ~28px. Every glyph is drawn edge-to-edge now, and Quick Start is at 62 — the
two together are the real doubling. **Check what fraction of the box the art actually uses before
reaching for a bigger `size`.**
**`THEME_META.mark` became `marks: { start, friends, groups }`** — one glyph per BUTTON rather than
one per theme. Three identical glyphs across Quick Start / Friends Activity / Groups is the
"palette that encodes nothing" problem in icon form: repeating a mark three times makes it
wallpaper. Fifteen glyphs now (pumpkin/ghost/spider, snowman/snowflake/fir, blossom/butterfly/
sprout, sun/wave/palm, leaf/acorn/tree). `pw_themes` 4j-4j4 asserts each slot's glyph AND that the
three are DISTINCT — a regression back to one shared glyph would otherwise pass every other check.
**★ AND THE CORRECTION FOR "TOO LOUD" OVERSHOT INTO "INVISIBLE".** Summer's rays first shipped as
twelve solid wedges over the Quick Start card; the fix took the effective alpha to ~0.05 and on a
real phone Mo could not see Summer's decor at all. Both readings came from a screenshot; only the
second was checked on a device. The middle: the sun is the anchor and carries real presence, the
rays stay glare, and **the clouds went BLUE-white — a white cloud on the sand canvas is ~1.05:1, so
the fix was the HUE, not more opacity.**
**Summer lost its rising motes** (Mo: "don't need suns floating in the background") — a second sun
is the one thing a screen with a corner sun does not need, and duplicating the theme's own anchor
is the same mistake as repeating one mark on three buttons. Gliding SEAGULLS and a palm anchored in
the BOTTOM-RIGHT replace them, which also puts decor in a corner Summer had nothing in. (It was
drawn for the bottom-LEFT first and Mo moved it right; the layer is anchored on one side only, so
the swap is two style keys — but the placement note below about which corner the NAV occupies is
about the pill's whole width and is unchanged by the side.) It carries COCONUTS at each crown,
added on Mo's ask after v3 was picked.
**★★ THE PALM WAS EVENTUALLY DRAWN BY A COLD-CONTEXT AGENT, AND THE THREE THINGS IT FOUND ARE THE
ONES MY FIVE ATTEMPTS NEVER REACHED.** Mo picked v3 of six; it iterated by rendering its own SVG,
LOOKING at the screenshot, naming what was wrong, and redrawing — six rounds, each judged at target
size, at 3x, and at 50% opacity over the real canvas. The findings, in order of how much they
mattered: (a) the serrations must be ASYMMETRIC sawteeth — a long ramp out to each peak and a short
sharp cut back on the tipward side — because evenly alternating teeth read as holly or oak, and
this single change is what made the fronds read as palm; (b) DRAW ORDER beat geometry at small
size — all dark fronds first, all light fronds on top, because interleaving them chops every
silhouette into fragments; (c) each frond's arch must bend DOWNWARD whichever way it points, since
rotating one fixed arched shape around the crown is exactly what produces a pinwheel. Plus a small
dark hub disc under each crown to close the star-shaped hole where seven tapering blade bases meet.
**The general lesson about the agent, though, is about the LOOP, not the model**: it could see its
own renders and judge them, which is the same thing that finally worked here manually — what it had
that I did not was a fresh eye and the patience to redraw six times.
**★ AND ITS PLACEMENT NEEDED A SEPARATE LAYER, NOT A SEPARATE POSITION.** Mo asked for the corner;
the corner is where the floating nav bar lives (measured: the pill spans x 14-414, y 868-918 on a
428x926 viewport). The decor layer is zIndex 150 and the nav is 50, so at the corner the trunks drew
straight over the Home button. The palm gets its OWN portal at **zIndex 45** — below the nav, above
nothing else — so it passes BEHIND the pill and the base is hidden by real UI rather than by the
viewport edge. `pw_themes` 4l1-4l7 pins that: portaled to body, pointer-transparent (container AND
every descendant), `0 < z < 50`, aria-hidden, and an `elementFromPoint` at the overlap proving the
nav is still on top. Red-proofed by putting it back at 150.
**★★ THE PALM TOOK FIVE DRAWS, AND WHAT ENDED IT WAS A REFERENCE PICTURE, NOT A BETTER ADJECTIVE.**
Four rounds of "looks bad" → redraw → "still looks bad" burned a lot of cycles; Mo then sent a flat
clip-art palm and the right answer was obvious in one look. **When two or three redraws in a row
miss, stop iterating on words and ask for an example.** Each miss was nameable and the names
generalise to any icon work here: (1) shapes rotated EVENLY through 360deg is a pinwheel, not a
crown — real ones fan into one hemisphere at uneven angles; (2) a blade that WIDENS toward its tip
is an agave leaf, not a frond; (3) a stroked trunk cannot taper, so it reads as a pole (fill a
wedge instead); (4) a rachis with drawn pinnae reads as a FERN — what makes a frond legible small
is a SOLID silhouette with deep serrations, not a skeleton with ribs; (5) one tree alone reads as
a sticker, two of different heights read as a place. The serrations are GENERATED by walking the
spine and alternating an outer and an inner offset, because hand-authored path data drifts as the
blade tapers and machine-generated teeth stay even.
**★ AND "HIDE THE BASE" CANNOT BE DONE WITH THE VIEWPORT EDGE HERE.** Running the trunks off the
bottom did hide the roots and drew them straight over the floating nav bar, because the decor layer
is zIndex 150 and the nav is 50. The reference's own answer — a SAND MOUND drawn last, over the
trunks — hides the base, keeps the tree clear of the nav, and costs one path. **When an ornament
must be occluded, occlude it with another ornament; the layer's z is fixed and it is above the
chrome on purpose.**
**★ AND THE PALM TOOK THREE DRAWS, EACH WRONG IN A NAMEABLE WAY** (Mo: "the tree needs to look
better... most importantly is the look"). (1) Fronds rotated EVENLY through a full 360deg is a
pinwheel, not a crown — a real palm throws its fronds into the upper hemisphere at UNEVEN angles
and lets the outer two droop past horizontal. (2) A blade that WIDENS toward its tip is an agave
leaf; a frond is a long narrow crescent that arches as it goes out, with a few teeth on the
underside for the pinnae. (3) A stroked trunk cannot taper, so it reads as a pole — it is a filled
wedge with a slight S and segment rings now. Lowered and shrunk so the trunk runs down behind the
nav instead of ending mid-screen, which is what made it look like it was floating.
**★ A ROTATION ANCHOR OUTSIDE THE VIEWBOX DRAWS NOTHING.** The palm's first cut put the crown at
(22,8) and then offset the svg to `top:-34 left:-30`, mapping the crown to (-8,-26) — so all five
fronds rendered off-screen and the only visible thing was a sliver of trunk. When a rotated group
vanishes, check where its rotation origin lands after the container's own offset.
**★★ THE SCAR: A PYTHON SLICE FROM `function X(` TO `function Y(` SWALLOWS EVERYTHING BETWEEN, AND
I DID IT TWICE IN ONE SESSION.** Deleting `Mote` by slicing to `function ThemeDecor(` also deleted
the seven ornament components AND the entire seasonal-mark block sitting between them; the repair
sliced the same way and deleted them again. Neither `sim_undef` nor the fast esbuild check caught
the first one on its own — **`npm run build`'s MISSING_EXPORT is what actually said "ThemeMark is
not exported"**, which is the documented "esbuild is not the real build" rule paying out again.
Delete a component by matching its OWN text, never by slicing to the next function; and after any
bulk removal, grep that every symbol you did not intend to touch still has a definition.
**★ AND I READ A GUARD'S `tail -1` AS ITS VERDICT AGAIN**, one commit after writing that exact scar
down. `sim_undef | tail -1` printed a per-file PASS while the real verdict two lines below said
FAIL with seven unresolved identifiers. Grep for `'^(PASS|FAIL) all'`, or read the whole output.
**★ AND A PERCENTAGE IS THE WRONG UNIT FOR "CLEAR OF THE HEADER".** The clouds kept landing on the
Workout/Exercises/History labels however small the percentage looked, because the tab row sits at a
fixed y (measured: 47-87 on a 428x926 viewport) while a percentage scales with the whole screen.
`top` is PIXELS now and the band is bounded against that measured number — verified by reading
every cloud's real `getBoundingClientRect().bottom` (30-34) against the tab row's top (47), not by
looking at a screenshot. A safe-area inset only pushes the tabs further down, so the bound holds on
device. The Spring/Fall branch got the same treatment: bigger was the ask, and further INTO the
corner is what keeps a bigger branch off the tab label.

## ★★ The audit of the corner-mark work: I shipped a regression on the App Review device (Aug 31)
A cold-context Fable audit of the five corner-mark/top-bar commits. Four findings, one of them
serious, and it is one I argued myself into.
- **★★ THE TOP-BAR INSET TRIM ONLY MADE SENSE FOR A NOTCH OR AN ISLAND, AND I SPENT IT
  UNCONDITIONALLY.** `max(calc(env(safe-area-inset-top) - 10px), 3px)` rests on the cutout being
  horizontally CENTRED while the row puts the logo hard left and the icons hard right. On a device
  whose inset comes from a classic FULL-WIDTH 20pt status bar — iPhone SE 2/3, and an iPad running
  this app in iPhone compatibility mode (`TARGETED_DEVICE_FAMILY = 1`, and **an iPad Air is the
  device App Review used**) — the clock is drawn hard LEFT and the battery hard RIGHT, exactly
  where this row puts its content. Trimming 10 of a 20pt inset put the wordmark at y ~12 and live
  tap area at y ~7, inside the band the system draws into.
  **And the comment I wrote to justify it was false**: "on a device with a small inset the bar is
  byte-identical" — a 3px FLOOR only protects an inset of 13 or less, and the regression band is
  13 to ~44. The floor was doing nothing for the case that mattered.
  Fixed by gating the trim on the inset being big enough to BE a cutout:
  `max(calc(env(...) - 10px), min(calc(env(...) + 3px), 23px))`. **Verified by evaluating the real
  CSS in a real engine at twelve inset values** rather than by arithmetic on paper: 0 -> 3,
  10 -> 13, 20 -> 23 (identical to pre-trim), 33 -> 23, 47 -> 37, 59 -> 49. Notch and island keep
  the full trim; everything below ~33 is back to the old behaviour.
  **The general rule: a trim justified by one device's GEOMETRY must be gated on that geometry
  being present.** `env(safe-area-inset-top)` is a distance, not a shape — it cannot tell you
  whether the thing it clears is centred.
- **A number tuned against another element's position has to be re-measured whenever that element
  moves.** `CornerBranch` was tuned so its ink ends at y 46.3 against a tab row at 47 — then the
  icon-padding change in a LATER commit of the same batch shrank the top bar and moved that row to
  43, so the leaves overlapped by 3.3px. -41 -> -46.
- A comment still claimed the spring grass sits at zIndex 150 one commit after it moved to 45.
- **★ THE PLANTED MARK HAD NO GUARD, AND WRITING ONE FOUND A FIFTH DEFECT THE AUDIT MISSED.**
  `pw_themes` 4m now asserts the placement MODE, not just which glyph renders: a kind in
  `MARK_PLANT` must carry `data-theme-mark-plant`, have its stem cropped by the card's bottom
  edge, keep its top INSIDE the card, and sit in a container that actually clips; a kind not in
  the table must stay a sticker. On its first run it caught the summer palm's crown being **cut
  flat by the card's top edge, 17.6px of it** — confirmed by a 4x screenshot before anything was
  changed. A trunk cropped along its length reads as continuing past the card; a crown cut flat
  reads as damage, which is the same distinction that keeps a spider from being planted at all.
  Palm shrunk 15%. Red-proofed at 8 failures.
  **Two probe bugs of my own, both caught before the result was trusted, and both about measuring
  the wrong box.** First it used the element's `getBoundingClientRect()` — but a planted glyph can
  be ROTATED about its base, and a rotated box includes empty corners, so the leaning palm looked
  broken when it was not. Then it took the union of `<path>` rects only — missing winter's fir
  trunk, which is a `<rect>`, and reporting the fir as not reaching the card edge when it does.
  Measure the INK, and remember that "the ink" is every drawn shape, not the one element type you
  happened to look at.
- **★ AND THE RUN THAT WAS MEANT TO VERIFY ALL THIS REPORTED "ALL PASS" WITH ONE SUITE MISSING.**
  `pgrep -f "http.server 8199" | xargs kill` in the SAME command line as `node build/run_sims.mjs`
  matches ITSELF — the documented sibling trap, reached from a new direction: it took out a
  battery child, the runner finished, and printed **`62 Playwright suites / ALL PASS`**. The
  missing one was `pw_themes`, the only suite that had changed. Exit code 144 was the other tell.
  **THE COUNT IS PART OF THE VERDICT** — `ALL PASS` over a silently smaller set is not a pass.
  Compare the printed suite count against `ls build/pw_*.mjs | wc -l`.

## ★★ THE NAV CLEARANCE WAS CHARGED TWICE ON HISTORY (Mo, Aug 31)
Mo: "See how you can't see around the nav bar at the bottom?" — a device screenshot of the History
tab with the keyboard up, a session card sliced off mid-row and an empty band between it and the
floating nav pill. **Exactly one element in a scroll chain may reserve the nav clearance: the one
that actually scrolls.** Same rule as "only ONE shell element may reserve the status bar", and it
was being broken here. The tracker tab's container is `flex:1 overflowY:auto paddingBottom:
NAV_CLEARANCE`, which is right for Workout and Exercises — measured, Exercises really does scroll
in it (scrollHeight 5027 vs client 883). **History does not**: it wraps its list in
`PullToRefresh`, whose own scroller is `flex:1` and already pays the 86px. So the child inherited
the parent's 86px shortfall AND added its own.
Measured at a keyboard-shrunk 572px viewport: the list was clipped at y **486** with the nav pill's
top at **506** and 172px of clearance for a 66px pill. After: the inner scroller runs 84 -> 572, so
content passes BEHIND the translucent pill and is visible through the glass — which is what
"seeing around the nav bar" means, and what the top bar's own deferred scroll-under TODO is aiming
at. Exercises is byte-identical (43 -> 572, padding 86, still scrolling).
**The tell was a scroller whose scrollHeight equals its clientHeight**: a container that pays for
clearance and never scrolls is paying for nothing and shrinking whatever is inside it. Enumerate
every `overflow-y:auto` ancestor with its rect and padding before assuming which one scrolls — the
first probe here grabbed the OUTER one and reported a perfectly healthy 43 -> 926, because the
History list had not loaded yet (`loadUserData` replaces history wholesale, so a localStorage-only
fixture shows "No workouts logged yet" — seed through the STUB).
**★ AND THE PLANTED MARK EXTENDED TO THE OTHER THEMES, WHICH IS WHERE THE TABLE PAID OFF.** Fall's
tree, Winter's fir and Spring's sprout are all planted now; Halloween's spider stays a top-right
sticker, because a spider is not planted and cropping one at the bottom edge reads as broken.
Two per-kind numbers had to be added rather than shared, and both were found by measuring, not by
eye: **insetX**, because the palm's trunk sits at 0.675 of its box and can stand 10px from the
corner while the bottom-CENTRED plants would lose half a crown there (44px); and a **size scale**,
because the palm LEANS so its crown swings down-left and a 140px box fits a 115px-tall card, while
an upright tree fills its box to the top edge and the same 140 cropped 13px off the crown. Only a
glyph that leans can be as tall as the palm.

## The top bar's icon cluster, and the halo variant that fits a tight row (Mo, Aug 31)
Mo circled the right-hand icons: too spread out. Measured, the whitespace between two 22px glyphs
was **28px — wider than the glyphs themselves** — because each button carried 11px of padding on
every side AND the row added a 6px gap on top of that. Padding is 9 and the three icon buttons sit
in their own **gap-0 group**, so the glyphs are 18px apart. The container keeps its 6px gap for the
CHIPS (rest timer, streak), which are separate objects and have to keep reading that way — setting
the container gap to 0 would have jammed those together too, which is why the icons needed a group
of their own rather than a smaller shared gap.
**★ `.seshd-hit`, NOT `.seshd-hit-y`, IS THE ONE THAT CANNOT BE USED HERE — the square halo is 44px
WIDE.** Buttons sitting edge to edge means it reaches past its own button and eats the neighbour's
edge, which is exactly what `build/tap_audit.mjs` exists to catch and what the `-y` variant's own
comment in the stylesheet says it is for. Measured after: the `::after` computes to **44px tall x
40px wide**, so the vertical target is a full 44pt and the horizontal is the button's own 40 — the
deliberate 4pt trade for the tighter spacing. Hit-tested on a 9x9 grid over each button: 100% of
every button's own area resolves to itself, zero steals.
**Probe note, and it is the documented whitespace trap again:** counting the sites with
`s.count('              style={TOPBAR_ICON_BTN}') + s.count('            style={TOPBAR_ICON_BTN}')`
reported **4** for three buttons — the 12-space string is a SUBSTRING of the 14-space one, so both
counts saw the same line. The replacement itself was correct (after the first pass that line no
longer has spaces immediately before `style=`), but the number was wrong; `grep -c` on the result
is what confirmed exactly 3.
**And the wrong screenshot got fixed first.** Mo's "tighten those up" arrived attached to the
exercise-detail screen and he later said he had posted the wrong image. The exercise-detail work
was kept — it stands on its own (20% less scroll, a duplicated session list removed) — which is
worth recording as the right call: **a fix aimed at the wrong target is still a fix if it is
independently correct; the thing to do is say so and then do the real one, not to revert it.**

## The planted mark, and a screen that listed the same sessions twice (Mo, Aug 31)
**★ "PLANTED" IS A TABLE, NOT A FLAG, BECAUSE ONLY SOME GLYPHS HAVE A BASE.** Mo drew it on the
Groups card: the palm filling the right half, trunk running off the bottom-right corner. That
placement only reads right for a glyph with a base — a cropped fir or tree reads as planted, a
cropped snowflake or ghost reads as broken — so `MARK_PLANT` keys the behaviour by kind and a kind
absent from it keeps the top-right sticker. Only `palm` is in it today; adding another is data.
Three things it has to carry, and each was needed: **the glyph's own base point** as a fraction of
its 24-unit box (the palm's trunk is at 0.675/1.033, not bottom-centre like tree/fir/sprout, so a
generic bottom-right anchor would not put the trunk in the corner); **a lean, rotated about that
base**, because the palm's crown sits only 5 viewBox units left of its trunk and without the
rotation the tree hugs the right edge instead of reaching across the card; and **`plantSize`
separate from `size`**, or one size for both would blow every other theme's sticker up to the
planted scale. The container needs `overflow:hidden` — that crop at the rounded corner is what
makes the trunk read as running off the card rather than stopping short of it.
**★ AND THE EXERCISE DETAIL SCREEN LISTED THE SAME SESSIONS TWICE.** Mo, from a screenshot of it:
"tighten those up." Spacing was the ask and spacing was tightened (band padding 28->14, tile
padding 10/12->8/11, every list row 11/14->9/13, section gaps 10->7) — but the real find was a
second **RECENT SESSIONS** block at the bottom rendering the same `historyData` the RECENT block
near the top already showed, in the WEAKER form: "3 sets", which this file already records as
telling a lifter nothing they want to know. The duplicate is gone and RECENT carries five, which
is what the lower copy showed. **Measured before and after on the same fixture: 1631px -> 1309px
of scroll, 20% shorter, with no information removed.** Same N-copies-drift class as the volume
maths, in content rather than code — and the same tell, that the copies had already drifted into
two different renderings of one fact.
**Method note:** the before/after was measured by `cp`-ing the working file aside, writing
`git show HEAD:src/App.jsx` over it, building, measuring, then `cp`-ing back — never
`git checkout -- <path>`, which WRITES AND STAGES and has silently reverted main here before.
`git status` checked after, as the standing rule requires.
**Non-finding worth recording so it is not re-chased:** Mo's screenshot showed the FRONT/BACK
labels and the Primary legend with no bodies above them, which looks exactly like the body-map
chunk failing to load. It is not: `BodyMap` renders a `MuscleIcon` while `useBodyMapData` is
pending and that fallback draws no FRONT/BACK labels at all, so their presence proves the data HAD
loaded. He had simply scrolled the figures up under the sticky header — the labels and legend sit
BELOW the figures, so they are what survives a small scroll.

## The sub-nav decor layer became a rule, not a one-off (Mo, Aug 31)
Mo: lighter and ~20% smaller palm, ~20% bigger Fall/Spring branch, "do they need more decor?"
- **The palm scales safely because the SAND MOUND is inside its viewBox.** It is what hides the
  trunk bases, so it shrinks with the tree and the "no roots, no visible base" property survives
  any size. 206x228 -> 165x182, opacity 0.5 -> 0.36.
- **★ THE BRANCH'S OFFSET IS DELIBERATELY *NOT* PROPORTIONAL TO ITS SIZE.** Measured in Chromium
  (env() = 0, which is the WORST case here — a real safe-area inset pushes the tab row down while
  the decor layer stays pinned to the viewport): the Workout/Exercises/History row starts at y 47
  and the branch's ink ended at 46.9, tuned to the pixel. Scaling the offset by the same 1.2 would
  have put the leaves at ~57, back on the labels — the exact failure the previous size bump had
  already been fixed for. 192x131 @ -26/-32 -> 230x157 @ **-41/-38**, which measures 46.3.
  **Anchoring it to `env(safe-area-inset-top)` was considered and rejected**: it would drop the
  whole branch 59px on device, straight onto the SESHD wordmark, to buy clearance the fixed offset
  already has there. Spring's blossoms hang lower than Fall's leaves (cy 72 vs 64) so its ink ends
  at 58.7 — into the row in Chromium, 47px clear of it on any real device.
- **★★ ANYTHING THAT TOUCHES THE BOTTOM EDGE BELONGS BEHIND THE NAV, AND THAT IS NOW A LAYER
  RATHER THAN A SPECIAL CASE.** `PalmCorner`'s zIndex-45 portal was written as a one-off; the
  moment a second ornament reached the bottom edge it reproduced the identical bug — Spring's new
  grass tufts grew straight through the Home and Profile buttons. `DecorBack` is that portal
  generalised (same `.seshd-decor-back` class, so `pw_themes`' portal/z/pointer contract covers
  every user of it instead of just the palm), and the sweep found a THIRD instance already
  shipped: Fall's skittering ground leaves were crossing the pill at 150. Rule: **150 is for
  ornaments that float OVER the app, 45 is for ornaments that are part of the GROUND** — and the
  occlusion that hides their base should come from real UI, not the viewport edge. Verified by
  `elementFromPoint` on all four nav buttons: every one hits its own button, none hits decor.
- **"Do they need more decor?" — the honest answer was an ASYMMETRY, not a wish for more.** All
  five seasonals already have Halloween's three-part shape. What Spring alone lacked was a BOTTOM
  anchor: Fall skitters leaves along it, Summer plants the palm in it, Winter settles snow on the
  nav, and Spring's petals fell out of a branch into nothing. Grass is what petals land on, so
  Spring got `GrassTuft` and Fall got nothing — it was already complete. **Before adding decoration
  because a theme "feels thin", name the thing it is missing that its siblings have.**
  `GrassTuft` reuses `seshd-dangle` rather than minting a tenth keyframe, with
  `transformOrigin:"50% 100%"` so the blades bend from the ground instead of pivoting about their
  middle — the whole difference between grass in a breeze and a windscreen wiper.
- **Probe bug worth keeping:** the measurement script found the corner branch as "the first `<svg>`
  child of the decor layer with a negative `left`". `GroundLeaf`'s left is `r(-6, 40)`, so a leaf
  mid-skitter matched first and the probe confidently reported a 21px svg at y 829 as the branch.
  Select by the property that actually identifies the thing (`width > 150`), not by one it happens
  to share with a sibling.

## Three device-screenshot fixes: the notch gap, mark size, and the palm that was still bad (Mo, Aug 31)
**★ THE DEAD STRIP UNDER THE CLOCK WAS ONE PADDING VALUE, AND THE ONLY WAY TO KNOW THAT WAS TO
READ WHAT ELSE RENDERS ABOVE THE TOP BAR — NOTHING DOES.** Mo circled the band between the status
bar and the SESHD row. For a signed-in, online user the offline bar and the guest banner are both
absent, so that entire strip is the top bar's own `padding-top`, which was
`env(safe-area-inset-top) + 3px`. **The full inset is Apple's clearance for content ANYWHERE across
the width, and it is over-cautious for THIS row**: the notch/island is horizontally CENTRED (the
island spans roughly x 151-277 of a 428pt screen) while this row puts the logo hard left and the
icons hard right. Measured against the tightest case — a Dynamic Island phone, inset 59, island
bottom ~48 — the full inset leaves 11pt of clearance doing nothing. It is
`max(calc(env(safe-area-inset-top) - 10px), 3px)` now: 13pt tighter on device (the old `+3` folded
in), and **the 3px floor makes it byte-identical wherever the inset is small or zero**, so the web
build did not move and the trim only ever spends headroom that exists. Verified in Chromium that
the bar is still exactly 47px with env() = 0.
**★ A ROTATED MARK PAINTS OUTSIDE ITS LAYOUT BOX, SO `top`/`right` ARE NOT THE MARGIN YOU THINK.**
Bumping the Discover tiles' marks 44 -> 62px pushed the tilted ones (palm, acorn, butterfly,
sprout) past the card: `MARK_TILT` is a paint-time `transform`, which does not affect layout, so a
62px glyph at 18deg paints ~7px outside its box on each side. At `top:2 right:4` the palm hung 6px
above the card's top edge and 3px past its right. Measured, not eyeballed — the probe reports each
mark's overflow against `closest("button")` on all five seasonal themes, and every value must be
negative. `top:10 right:12` clears it with the palm tightest at 2.9px / 4.9px.
**★★ AND THE SMALL PALM REPRODUCED, EXACTLY, EVERY FAILURE THE BIG PALM'S SIX REDRAWS HAD ALREADY
CATALOGUED.** Mo: "the palm tree there looks really bad." It was a STROKED line trunk (cannot
taper, so it reads as a pole) plus ONE teardrop blade rotated evenly around a point (a pinwheel of
agave leaves, not a crown) — the two named failures from the `PALM_SCENE` work, sitting in a glyph
nobody re-read when that work landed. **The fix was to share the geometry, not to redraw by hand**:
`frond`/`trunk`/`disc` are lifted out of the `PALM_SCENE` IIFE into `PALM_GEO`, and `PALM_MARK_PATHS`
builds a 24-unit tree through the same generators, so it inherits the asymmetric sawteeth, the
downward arch and the filled tapering trunk for free. **The one thing that does NOT carry across
scale is the frond COUNT**: the scene's crowns are 206px wide and read fine with seven, and the
same seven at 44-62px merge into a single blob with no silhouette left. Five longer, narrower
blades keep the gaps that say palm. Settled by rendering three candidates at 62px, at 44px, at 3x
and at the real 0.34 alpha and looking at them — the 3x view alone would have picked the wrong one,
because the density that ruins the small size looks lush when it is big.
**General rule from all three: when a redraw or a resize lands, re-read the OTHER places the same
thing is drawn.** The palm mark and the scene were one tree at two sizes and only one of them got
the lessons.

## Winter puts snow on the nav bar, and it is drawn INSIDE the pill (Mo, Aug 31)
Mo: "For winter, maybe add a little snow on the nav bar?" `NavSnow` renders a settled snow band with
three small icicles as the FIRST CHILD OF THE NAV PILL, gated on `themeDecorOf(C.id) === "snow"`, and
that placement is the whole design decision. The pill already sets `overflow:"hidden"` and
`borderRadius:26`, so drawing inside it clips the band to the pill's own rounded top edge for free
and the snow inherits the pill's shrink transform, staying attached while the bar animates. The
obvious alternative — an overlay positioned over the nav — would have had to re-derive the pill's
geometry (its padding, its radius, `env(safe-area-inset-bottom)`), which is a copy of a layout that
drifts the moment the bar changes. **When decoration has to sit on a specific element, put it in that
element and let the existing clip do the work; do not restate its geometry from outside.**
It is deliberately NOT part of `ThemeDecor`: that layer is portaled to `document.body` at zIndex 150
and belongs to no particular element, while this belongs to exactly one. Same reason `ThemeMark`
(the per-button seasonal glyphs) is its own mechanism rather than another ornament in the ambient
layer. `aria-hidden`, `pointerEvents:"none"`, no animation — it is settled snow, and the nav is the
most-tapped surface in the app.

## ★★★ THE INVISIBLE-OVERLAY CLASS, SWEPT EXHAUSTIVELY (Aug 30) — and the mirror case was the half nobody had looked at
Mo: "go deep into the invisible-overlay bug to make sure it's all clear for good." Inventorying
every full-cover overlay (`position:fixed/absolute` + `inset:0` + a zIndex) found **33**, but only
**five are navigation-level**: Activity and Messages at 40, the profile at 60, the chat at 65, the
post view at 70. Everything at 200+ is a portaled modal or sheet that covers all of them and is
opened from whatever is already on top, so it cannot produce this bug; and overlays with a small z
INSIDE one of those (a `moreOpen` menu at 50 inside the z60 profile) are in their parent's own
stacking context and are likewise fine. **The class only exists among those five.**
The first pass fixed one direction — presenting something that lands UNDER an overlay already up.
**The mirror case is presenting something BELOW them in the stack, and three live paths did it:**
- a **kudos/comment push** called `setShowActivity(true)` — Activity is z40, so with a profile,
  chat or post open it mounted invisibly;
- a **streak push** called `setTab("tracker")`, changing the tab under whatever was covering it;
- **`handleOpenCode`** switched to the tracker tab — reachable today by tapping the Import chip on
  a post opened from a shared link, i.e. inside the z70 overlay, so the code sheet opened on a
  screen the user could not see.
The full contract is now four helpers, and the rule is which of them you reach for:
`presentChat` (clears postView, KEEPS the profile so Message → Back returns to it),
`presentProfile` (clears postView + chat), `dismissOverlays` (clears all three), and
`presentActivity` (dismiss, then show). **Anything presenting a nav-level screen goes through
these; anything presenting something below them calls `dismissOverlays()` first.** A raw
`setChatPeerId`/`setProfileUserId`/`setShowActivity`/`setTab` that OPENS rather than closes is how
this returns a fourth time.
Guard: `pw_sharepost` §11 drives DM → shared post → tap author and asserts the profile is actually
PAINTED (`elementFromPoint`; `innerText` reports covered DOM). Red-proofed.

## One red→green ramp for the whole body map (Mo, Aug 30)
"The colour for body map in Volume is different than readiness and strength, they should all match
red to green (also makes theme easier I think?)." Correct on both counts. Readiness and Strength
both went through `_readyColor` (red → gold → green, interpolated from the AA-safe theme tokens);
**Volume was the only tab on `_heatColor`, a volt ramp with hardcoded per-theme RGB triples**. So
the same widget spoke two colour languages depending on a tab, and a new theme would have had to
hand-author two more triples for the odd one out — which is exactly the theming cost Mo intuited.
Volume now uses `_readyColor` too and **`_heatColor` is deleted**; its last other caller (the
per-muscle list's "4-9 growing" colour) moved to `C.green`, so the entire body map is now driven by
theme tokens with no bespoke ramp anywhere.
**The zero case is the detail that mattered**: `_heatColor` guarded `t <= 0` itself and
`_readyColor` does not, so a straight swap would have painted an UNTRAINED muscle bright red.
A muscle you simply have not trained is absence, not an alarm — that is the whole point of
`emptyMuscleCol`, and the guard moved to the call site. Verified by reading the rendered `fill` of
every `[data-muscle]` path on all three tabs in both themes: Volume shows reds/oranges with
`#525460` for the zeros, Readiness greens, Strength the no-data grey.
**Consequence worth knowing before someone reports it as a bug:** a mid-week map now reads REDDER
than the old volt ramp did, because red means "not yet at target" rather than "faint". The scale is
`t = sets/20`, so amber lands at 10 sets — the floor of the productive band — and green at 20,
which matches the app's own guidance and the per-muscle list's bands. If that ever feels punishing,
the knob is the curve, not the palette.

## ★★ THE INVISIBLE-OVERLAY BUG IS A CLASS, AND RAISING A Z-INDEX ONLY MOVES IT (Aug 30)
Third time in one session. z55: a chat opened from a profile mounted UNDER the profile's z60
portal. Fixed by going to z65 — and the Fable audit then found the same failure one layer up: a
"dm" push tapped while the POST overlay (z70) is open mounts the chat beneath it, and ChatView
still polls and PATCHes `read_at`, so unread DMs are consumed unseen. It also found the reverse on
three paths the previous commit's own comment claimed were impossible ("nothing in ChatView opens
a profile — verified"): true of ChatView, false of the POST overlay's `onUserClick`, the "follows"
push, and the `/u/<id>` universal link, each of which opens a profile at z60 while a chat sits at
z65 above it.
**The root cause is that a z-index cannot express a navigation STACK.** The same two screens want
opposite orders depending on where they were opened from — Message-from-profile wants chat above
profile; a follow push wants profile above chat — so no fixed assignment is right for both.
**`presentChat(uid)` and `presentProfile(uid)` close it by construction**: each dismisses anything
that could paint over the thing being presented (`presentProfile` clears postView AND chatPeerId;
`presentChat` clears postView, leaving the profile so Message-from-profile still stacks correctly).
All eight entry points go through them — push routing ×2, the universal-link handler, the post
overlay's author tap, MessagesScreen's `onOpenChat`, ProfileScreen's `onMessage`, the Activity
avatar and the story viewer. **Use them for any NEW entry point; a raw `setChatPeerId`/
`setProfileUserId` that opens (rather than closes) an overlay is how this returns a fourth time.**
Guard: `pw_sharepost` §11 drives DM → shared post → tap author and asserts the profile is actually
PAINTED (`elementFromPoint`, not `innerText` — an overlay does not remove the DOM beneath it).
Red-proofed: restoring the raw setter reports "COVERED by DIV".
**A source-level count of the raw setters was written first and thrown away** — it would have
broken on any unrelated edit and reported a number instead of a symptom. Behaviour where it can be
driven; this repo already has the rule that nothing in the battery should assert on source text.
**Probe bug worth keeping**: the first version of §11 asked `elementFromPoint` and rejected the hit
because the topmost node was the profile label's own parent BUTTON. "Covered" means the hit lands
on a DIFFERENT branch — test both containment directions, or a visible element reads as hidden.

## The sheet grab area is 44px, not the 20px the bar occupies (Mo, Aug 30)
"Make where you have to swipe down a little bigger instead of it just the edge of the sheet." The
handle's row was `padding:"10px 0 6px"` around a 4px bar — a **20px** target for a gesture that
needs you to land on it AND move without leaving it. It is 44px now, the same number `.seshd-hit`
uses everywhere else. **Real padding, not a `.seshd-hit` halo**: a halo would extend invisibly over
the first row of the list below and swallow its taps, which is the documented hazard that
`build/tap_audit.mjs` exists to catch. Growing the handle's own flex row pushes the content down
instead, so nothing overlaps. `pw_sheetdrag` asserts `>= 44px` (red-proofs at exactly 20).

## ★★ MODALS BLENDED INTO THE PAGE, AND NO SCRIM OPACITY COULD HAVE FIXED IT (Aug 30)
Mo, from a screenshot of the Close Friends picker: "the list kind of blends in, we have this
problem in a lot of lists." He was right, and it was systemic — **24 hand-built modal backdrops
with no shared rule**: panels on `C.surface`, on `C.bg`, on hardcoded `#0A0A0A`, scrims anywhere
from 0.45 to 0.95, border and shadow present or absent at random.
**★ THE MEASUREMENT IS THE WHOLE STORY, AND IT RULES OUT THE INSTINCTIVE FIX.** The picker's panel
was `background:C.bg` — the DEEPEST layer token — on a `rgba(0,0,0,0.6)` scrim, with no border and
no shadow. Panel vs its own backdrop: **1.04:1**. And darkening the scrim cannot help, because on
this theme the page is already near-black: `#0b0b0e` at 60% black is `rgb(4,4,6)`, and **even a
100% opaque scrim leaves `C.surface` at 1.24:1** (swept 0.6→1.0). The panel would have to become
light grey to clear the 3:1 graphical floor, which would wreck the dark theme. **So the EDGE is
the only lever**, and `C.border` (#33333d) is calibrated for a card sitting ON the page — over a
scrim it measures 1.64:1.
New token **`C.overlayEdge`**: `#5e5e6b` on dark (**3.21:1** against the backdrop, 2.66:1 against
the panel it edges), and simply `C.border` on light. **Light needed nothing** — a scrim over the
warm off-white canvas lands at `rgb(98,98,97)`, where the panel already measured 5.60:1. That
asymmetry is the point: the same modal is fine on one theme and invisible on the other, so
**measure a surface pair on BOTH themes before concluding either way**.
Applied as two shapes, deliberately not one: **six centred modals** (Close Friends, the group
workout picker, PlateCalcModal, Edit Profile, EditPostModal, and one ProfileScreen modal that had
neither border nor shadow) move to `C.surface` + a full `overlayEdge` perimeter + a shadow; **twelve
bottom sheets** keep `C.bg` and only get `overlayEdge` on their `borderTop`, because a bottom sheet
fills enough of the screen to read as a new surface rather than a floating card and only its top
edge faces the scrim. Repainting all twelve would be a broad visual change for a problem that lives
on one hairline.
**★ AND THE SWEEP MISSED SEVEN PANELS, INCLUDING THE MOST-SEEN MODAL IN THE APP.** The Fable audit
found `ConfirmHost` (every destructive confirm), `SharePostHost` and `ReportHost` still on
`C.border`, plus three bottom sheets in files the commit had already touched (AICoachModal, the
New Group sheet in DiscoverScreen — 280 lines from the Close Friends modal it *did* convert — and
GroupDetail's post menu). Worse, **Edit Profile got HALF the fix**: the surface was swapped and the
edge was not, because the replacement pattern required a `boxShadow` immediately after the border
and that one modal has none, so it silently matched nothing. All seven fixed; `grep -c
'borderTop:\`1px solid \${C.border}\`'` is now 0 across every source file. **A bulk style
replacement that requires two adjacent properties will skip the site that has only one — verify
the count changed, do not assume the pattern matched.**
**Scanner note worth keeping:** the inventory script flagged `BodyTrackingScreen.jsx:128` as a
blending panel; it is a 22px "Remove photo" button with an `rgba` background, not a modal at all.
A regex that finds `position:fixed` + an rgba background cannot tell a backdrop from a chip — read
every hit before acting on the count.
**And the verification honestly labelled**: the navigation to this picker could not be driven in
the harness (its All Friends/Close Friends toggle does not render in a fixture with no close
friends, and two attempts to reach a substitute modal matched the trigger BUTTON rather than the
modal — the documented "a marker both screens render cannot distinguish them" trap, twice). What
was verified is the part that changed: the real tokens, the real scrim and the real panel geometry
rendered before/after in both themes and looked at. The arithmetic above is exact; the on-device
navigation is not covered by a suite.

## ★★ A DM SWIPED BACK ONTO A BLACK SCREEN — AND index.css'S OWN COMMENT HAD NAMED IT (Aug 30)
Mo, from the device: "When I'm in a DM swiping to go back shows a black screen not what's behind."
`chatPeerId` was an EARLY RETURN from `AppInner`, so while a chat was open **nothing else was
rendered**. `EdgeSwipeBack` translates its own node aside and the strip it uncovers was the bare
`#0a0a0a` that `src/index.css` paints on the root. **That colour was chosen for this exact
gesture** — index.css's comment says so in as many words ("the strip behind the chat screen during
an iOS edge-swipe-back") — but painting the gap dark was a MITIGATION, never the fix, and
black-instead-of-white is still a black screen. Reproduced in Chromium before touching anything:
the chat had moved 200px and the vacated strip was empty.
Identical defect and identical fix to the profile screen's, which `pw_swipeback` was written for
after the same symptom — **the class survived because that suite only ever covered the profile.**
The chat is now an overlay inside the shell (`position:absolute; inset:0; zIndex:55`), so the
Messages list (or whatever you came from) stays mounted and slides in the way iOS does.
**zIndex 55 is chosen, not arbitrary**: above the nav's 50, so a DM still covers it exactly as it
always has — which is also why it needs no line in `switchTab`, that rule being for overlays the
nav floats OVER — and below the profile/post overlays at 60, which must open on top of a chat.
**This also fixes the host dead-zone at the root** rather than by the workaround one commit
earlier: `renderGlobalHosts()` existed because the chat return had to re-mount ToastHost/
ConfirmHost/ReportHost/SharePostHost by hand. The chat is no longer a separate return, so they are
simply there. `renderGlobalHosts` is kept — **the other seven early returns (publicRoute,
authLoading, recoveryNeeded, no-session, guest authPrompt, !dbReady, onboarding) still mount none
of them**, so a toast fired from the auth or onboarding screens has nowhere to land. Pre-existing,
not swept, and worth knowing before assuming a toast appears there.
**★ THE FIX EXPOSED A BUG THAT HAD BEEN INVISIBLE TO EVERY CHECK BECAUSE OF THE BUG ITSELF.**
With the Messages list finally mounted behind an open chat, `pw_sharepost` 4c ("no raw URL is
printed at the user") went red — on the LIST's thread preview, which had always rendered a shared
post's body verbatim: *"You: A workout on Seshd http://…/p/4444…"*. Nothing could see it, the
suite included, because the list was unmounted whenever a chat was open. `previewText()` collapses
it to "…· Shared a post". **A screen that is never rendered is never tested** — when an early
return becomes an overlay, expect its neighbour's latent defects to surface at once.
**Guard: `pw_chatswipe`** — drives a real edge-swipe out of a DM and asserts the Messages list is
in the uncovered strip. **Its own first draft matched `/Pally|MESSAGES/` and PASSED on the broken
build**: the chat header contains the peer's NAME, so the check was reading the very screen it was
meant to see past. Anchored on the list's own `MESSAGES` heading now. **A marker both screens
render cannot distinguish them** — and note 4c had to be SCOPED to the thread for the mirror-image
reason, since `innerText` now reports the list behind it (the documented overlay trap, from the
other direction).

## ★★ The audit of the share feature: SIX real defects, and the worst was the class I'd just "fixed" (Aug 30)
A cold-context audit of the two share commits found six confirmed defects plus one vacuous check.
The pattern worth keeping: **fixing one call site of a class is not fixing the class.**
- **★★ `renderPostOverlay` WAS ADDED TO THE CHAT RETURN AND THE FOUR GLOBAL HOSTS WERE NOT.**
  `toast`, `confirmAction`, `reportContent` and `sharePostTo` are module-level setters into
  components that live in ONE return; `chatPeerId` early-returns past it, so all four were silent
  no-ops inside a chat. On the post overlay opened from a DM — the one arrival path the feature
  exists for — Share did nothing, Report did nothing, Delete never raised its confirm sheet so the
  post was never deleted, and Edit set AppInner state that rendered nothing there and then popped
  a modal unbidden on the way OUT of the conversation. **PRE-EXISTING beyond this feature**:
  ChatView's own "···" Report button and its "Couldn't send" toast were in the same dead zone.
  `renderGlobalHosts()` is now called by both returns. **None of the OTHER early returns
  (publicRoute/authLoading/recoveryNeeded/no-session/guest/!dbReady/onboarding) mount the hosts
  either** — pre-existing, deliberately not swept here, and worth knowing before assuming a toast
  fires on the auth screen.
- **★ EVERY ACTION ON THE POST VIEW WAS DEAD, BECAUSE `handleKudos`/`handleComment` OPEN WITH
  `store.posts.find(...); if (!post) return`.** A post opened from a shared link is BY DEFINITION
  one the client has never loaded — that is the premise of the feature, and its own author-lookup
  comment says so. Tapping the flame ran its local pop animation and wrote nothing, anywhere, with
  no error. Rendering `postView.post` (a detached snapshot) broke it from the other side too: the
  optimistic `setStore` could never reach it. Fixed by MERGING the fetched post into `store.posts`
  — the established pattern, not a new one (ProfileScreen already merges a foreign user's posts in,
  deduped by id, for the same reason) — and rendering the live copy. `feedPosts` filters on
  `following`, so this cannot smuggle a stranger's post into the feed.
- **A THROWN FETCH IS NOT "YOU CAN'T SEE THIS".** The catch set the same `false` an empty result
  produces, so a 20s timeout rendered "deleted, or the person keeps their account private" — a
  false statement about someone else's settings — and the guard never refetched. Worse: open a
  link signed out, get refused by RLS, then sign in, and you stay latched on the wrong answer for
  the session with the URL already stripped. There is a third state (`"error"`) with a Try again.
- **`SharedPostLink` DISCARDED EVERY LINE AFTER THE FIRST.** Correct for the two-line body the app
  writes, wrong the moment Copy link shipped: paste a link, type "we should try this Friday", and
  that sentence is stored in the message row and rendered nowhere. It now drops only the URL line.
- **The blocked-user filter was not copied** from MessagesScreen's own people picker (the
  one-guard-didn't-get-copied class, again). Not a leak — `messages` INSERT carries
  `NOT is_blocked_between` — but it offered a recipient the app knows it cannot send to and
  reported the refusal as a connection problem.
- **Share was the only feed action without `requireAuth`.** Gated on the SEND half only; Copy link
  and Share via… need no account and a public post's link is public.
- **★ AND THE RED-PROOF CAUGHT MY OWN NEW CHECK BEING VACUOUS — TWICE OVER.** The kudos check
  passed with the fix reverted, because the fixture's shared post was ALSO the feed's post, so
  `store.posts.find` succeeded either way. Section 7 now opens a post the feed query never returns,
  authored by someone not followed, which is the real shape. And check 2c ("I am not offered as a
  recipient") could not fail because the fixture had no self-follow row — the app's own
  `u.id !== currentUserId` guard could be deleted with it green. Both fixed; all three fixes
  red-proofed SEPARATELY. Second scar in two days for the same trap: **restoring `src/App.jsx`
  from a scratch copy does NOT rebuild `dist`**, and the first red-proof run measured the stale
  bundle and reported the two results swapped.
- **Verified clean by the same audit, worth not re-litigating**: the link-not-copy design holds —
  the message body and the group row carry no workout jsonb, volume, sets or image, and `posts`
  SELECT is owner-or-public-or-accepted-follower AND `NOT is_blocked_between`, so a group member
  who does not pass the poster's RLS gets `[]`. `POST_ID_RE` is a fully anchored uuid and a share
  code is `IGNITE-`/`WO-`, so neither shape can match the other. Contrast measured on the new UI:
  "TAP TO VIEW" 6.78:1 light / 8.57:1 dark, the Copy link icon 4.86:1, the checked tick 15-17:1.
  The UNCHECKED ring is 1.27:1 — but that is the app's existing convention for every selection
  control, not something this feature introduced.

## ★★ THE "DELETE MY GROUPS" CHOICE SHIPPED INERT, AND A STALE uuid COULD BRICK DELETION (Aug 29)
A cold-context audit of the group-ownership work found two CONFIRMED defects in it, both mine, and
the second is the more serious thing this project has shipped in a while.
**★ THE CHOICE WAS SILENTLY DISCARDED — THE UI PROMISED ONE THING AND THE SERVER DID THE OPPOSITE.**
`deleteAccount`'s table loop deletes `profiles`, which fires
`trg_transfer_groups_on_profile_delete` and hands every created group to a live heir. The destroy
path lived in the EDGE FUNCTION, which runs LAST — so by the time it queried
`groups?created_by=eq.<uid>` the trigger had already changed `created_by` and it matched **zero
rows**. A user who read "The group and every member's posts in it are erased", picked it, and typed
DELETE got the group kept, handed over, every post intact, and **no error anywhere**. The feature
only worked on the path where the client's `profiles` delete FAILED. Fixed by moving the whole
created-group handling client-side, BEFORE the table loop — the only ordering that can work, since
the trigger fires the instant the profile dies. `handleCreatedGroups` and the `deleteGroups` body
flag are deleted from the edge function rather than left as dead code.
**★ AND THE GUARD COULD NOT SEE IT, BECAUSE IT ASSERTED A MESSAGE INSTEAD OF AN OUTCOME.**
`pw_deleteaccount` §5 checked that a `deleteGroups` boolean REACHED the edge function. It did —
into code that could never act on it. **Assert the effect, not the flag**: it now asserts a real
`DELETE /groups` happens, and that it happens BEFORE the `profiles` delete that would otherwise
transfer the group away. Red-proofed against the shipped-inert build, where the UI checks stay
green and only the effect checks fail, naming the cause.
**★ A STALE uuid IN `member_ids` PERMANENTLY BLOCKED ACCOUNT DELETION — proven live (rolled back).**
The trigger picked the heir with `... where m <> OLD.id limit 1` and never checked the heir still
EXISTS. `member_ids` has no FK, so any deletion path that isn't the app's own (dashboard, admin
API, manual SQL) leaves a dead id behind. Assigning it to `created_by` violates
`groups_created_by_fkey` → **23503** → the `profiles` DELETE aborts → the whole `auth.users` delete
aborts → the edge function returns `delete_failed` and the user is told to contact support,
FOREVER, until someone hand-edits the array. Account deletion must never be blockable by stale
data, least of all with App Review pending (5.1.1(v)). Fixed three ways: the heir must have a live
`profiles` row; selection is `unnest(...) WITH ORDINALITY ORDER BY ord` so "longest-standing" is
requested rather than assumed; and the trigger now scrubs `OLD.id` from EVERY group's `member_ids`,
not just created ones — closing the SOURCE of stale ids instead of merely surviving them.
`remove_user_from_all_groups` stays as an idempotent backstop.
**Repo/deployed divergence caught again**, comment-only this time: the deployed v5 carried a
sentence the committed copy had truncated, i.e. the deploy came from a working copy that was not
what got committed. Redeployed from the committed file (v6) and re-synced. **Diff the deployed
function against the repo whenever either changes** — `get_edge_function` via MCP.

## ★ Swipe-to-close was wired to 1 of 15 sheets, and broken on that one (Aug 29, 2026)
Mo, from the device: "the swipe down to close doesn't work on Body Battery sheet or any other
sheet." **Both halves were true and they were different bugs.**
**It was opt-in and only ONE caller had ever opted in.** `dragHandle` was passed to the Body
Battery sheet and to none of the other fourteen — the feature shipped believing "all nineteen
sheets can take it", which was a statement about the COMPONENT, not about the app. Same shape as
the dead `showGroupShare` UI: capability built, call sites never wired.
**★ AND THE FIRST FIX MISCOUNTED ITS OWN WORK — "nine sheets have it now" was false, it was
SEVEN**, leaving five dismissible sheets (ReportHost, ExercisePickerSheet, swap-exercise,
templates, and the group-create sheet) still without it, i.e. the same complaint could recur
verbatim. **11 of 15** have it now; the four without are the deliberately non-dismissible
`workoutSummary` and `AICoachModal` (both `onClose={() => {}}`), the small `postMenu`, and
GroupDetail's own sheet. Count the call sites with a grep before writing a number into a commit
message — an audit caught this one, nothing else could have.
**★ AND ON THE ONE THAT HAD IT, THE HANDLE SAT INSIDE THE SCROLLER.** The Body Battery panel is
itself the scroll container (`overflowY:auto` + `WebkitOverflowScrolling:touch`) and `Sheet`
rendered the handle inside it. On iOS a touch that begins inside a momentum scroller is claimed by
WebKit's compositor **before any JS runs**, and `touch-action:none` on a child cannot take it back
— the same class as the `pan-y` reorder grip, and equally invisible in Chromium. `pw_sheetdrag`
dispatched real TouchEvents, watched the panel follow the finger, and passed throughout. **When a
handle is present the panel is now a flex column and the caller's scrolling moves to an inner
element below the handle.**
**The guard is STRUCTURAL, because the gesture one cannot see this.** `pw_sheetdrag` now asserts
the handle has no scrolling ancestor. Red-proofed: restoring the old shape leaves every gesture
check GREEN and fails only the structural one — which is the whole lesson, stated once more: the
property is the bug, so assert the property.
**Two regressions the battery caught, both mine, both worth keeping as rules.**
(1) **Three sheets already drew their own decorative grab bar** (`width:36,height:4`), so enabling
the real one rendered TWO — and on the finish sheet, which has no `maxHeight`, the extra height
pushed its buttons out of the viewport. Grep for the hand-drawn shape before adding a component
that draws it. `GroupDetail`'s copy stays: that sheet has no `dragHandle`.
(2) **★ A WRAPPER BETWEEN A FLEX PARENT AND A `flex:1` CHILD SILENTLY KILLS THE SCROLL.** The first
cut wrapped children unconditionally. Settings manages its own column layout — fixed header plus
its own `flex:1` scroller — so the new non-flex div between panel and scroller left it unable to
scroll: Playwright scrolled, and Sign Out stayed "outside of the viewport". The wrapper is now
interposed ONLY when scroll keys were actually extracted (`needsInner`), and the flex defaults are
spread BEFORE the caller's `panelStyle` so a caller that declares its own layout still wins.
**A string with leading whitespace matches INSIDE a more-indented line.** Removing the duplicate
handles by `s.count(...) == 1` failed because the 14-space form is a substring of the 16-space one.
Match whole lines (`ln.strip() in targets`) when the only difference is indentation.
**`pw_bbsheet` needed loosening in the RIGHT direction**: it asserted `overflowY` on the PANEL,
which no longer owns the scroll. It now asserts that SOMETHING inside the sheet scrolls — still
red if nothing does, so the invariant it protects is intact while the node assumption is gone.

## ★ Account deletion, completed (Aug 29, 2026) — and MOST of the "gaps" were never gaps
Mo asked for the account-deletion completeness work to be taken on. **The first thing it produced
was a correction to the list that prompted it.** An earlier audit flagged `notifications`,
`typing_status` and `reports` as left behind; all three CASCADE. `profiles.id` cascades from
`auth.users`, and from `profiles` so do comments, exercise_notes, follows, group_posts, groups,
kudos, messages, notifications, personal_records, posts, programs and
workout_history (`reports` is the exception — see the Dec 13 correction below); blocked_users, typing_status and workout_codes cascade straight off `auth.users`.
So the edge function's auth delete already erases nearly everything, and **the client's 13-entry
table loop is largely redundant with its own last entry** (`profiles`). Measure the FKs before
believing a list of orphans — three of that list's four items were wrong.
**Exactly four user-referencing columns have no FK at all**, and the decisions were:
  * **`groups.member_ids`** (uuid[]) — a real bug, now fixed. A dead uuid stayed in every group
    forever, inflating the member count and satisfying `auth.uid() = ANY(member_ids)` checks for an
    id that cannot exist.
  * **`client_errors.user_id` / `feedback.user_id`** — ANONYMISED (`user_id = NULL`), not deleted:
    the value is the stack trace and the message, and unlinking the identity is what erasure
    actually requires. **Must be server-side** — both are INSERT-only under RLS (no SELECT/UPDATE/
    DELETE policy), so a client attempt is a silent 0-row no-op.
  * **`code_redeem_failures.actor`** — DELIBERATELY LEFT. Rows self-expire (opportunistic cleanup
    on each call keeps the table at 0), and erasing a user's failures on request would let someone
    reset their own rate limit by burning an account. Documented in-function so it is not "fixed".
**★ A SERVICE-ROLE CALL HAS `auth.uid() = NULL`, AND A TRIGGER THAT READS IT WILL REFUSE YOU.**
The member_ids fix first shipped as a plain PostgREST PATCH with the service key, and the live
end-to-end test returned **`groups/<id>:400`**. `enforce_group_creator_manages` reads `auth.uid()`,
which is NULL for a service-role call, so it saw a non-creator rewriting membership without
removing exactly themselves — and correctly refused. **The trigger was right; the caller was
wrong.** Its own rule already permits a member removing exactly themselves, which is precisely what
account deletion is, so `remove_user_from_all_groups(uuid)` (SECURITY DEFINER) sets a LOCAL
`request.jwt.claims` to act AS the departing member and satisfies the guard honestly rather than
disabling it. **EXECUTE is service_role-only** and that is load-bearing — `p_user` is an arbitrary
uuid, so an exposed grant would let any caller evict anyone from any group (verified by role:
anon/authenticated false, service_role true). Same `set_config` technique as the tbar and demo-shift
work; the new part is that it applies to your OWN server-side code, not just to migrations.
**★ AND `criticalFailed` WAS ABORTING THE ONE STEP THAT COULD HAVE SAVED IT.** A failed table
delete returned early and never called the edge function. That is backwards: an FK cascade bypasses
RLS and every per-table transport failure the loop could hit, so the edge function is strictly MORE
capable of erasing the data than the loop that just failed. Aborting left the user with their data
present AND their login live — the worst of both. It runs regardless now, and the outcome is
decided from the combination; the old copy also asserted "Your data was removed" unconditionally,
which was false on exactly the run where the loop had failed too.
**A 0-ROW DELETE IS A SILENT FAILURE, AND THE DETECTION WAS ALREADY BEING THROWN AWAY.** An
RLS-filtered DELETE returns 200 and raises nothing. `sb.query` already sends
`Prefer: return=representation` on EVERY request, so each DELETE hands back the rows it removed and
the loop was discarding them. Only `profiles` is checked (exactly one row must exist, so 0 is
unambiguous); for the other twelve, zero rows is legitimate and asserting on it would invent
failures. Do not generalise the pattern to a table whose SELECT policy is narrower than its DELETE
policy — representation is filtered by SELECT.
**Verified END-TO-END against the deployed function, not just in the stub**: two disposable accounts
created via SQL, signed in through `/auth/v1/token` and deleted through the real edge function via
`net.http_post` (the sandbox cannot reach supabase.co directly). Run 1 caught the 400. Run 2, as a
plain MEMBER of a group they did not create: `{"ok":true}` with no residueProblems, auth identity
gone, profile gone, telemetry anonymised, **group survived**, members 3 → 2, stale id absent, and
the real group byte-identical to its pre-test state. **A deployed function that has never been run
is unverified** — the stub suite cannot see any of this, since it stubs the edge function out.
**Sweep item to add (step 5):** `select count(*) from groups g, unnest(g.member_ids) m where not
exists (select 1 from profiles p where p.id = m)` must be **0**. It is the standing detector for
this whole class, and no Playwright suite can see it.
**★ RESOLVED (Mo, Aug 29): `groups.created_by` CASCADED, AND NOW OWNERSHIP TRANSFERS.** Deleting
a group CREATOR's account used to delete the group and, via `group_posts.group_id`, **every other
member's posts in it** — data loss for other people, where privacy only requires the creator's own
rows to die. Every comparable product (WhatsApp, Facebook Groups, Reddit) keeps the container and
moves or vacates ownership; Discord/GitHub/Slack instead BLOCK deletion until you transfer, which
was rejected here because Apple requires account deletion to be straightforward (5.1.1(v)) and
"hand over your groups first" is exactly the friction that invites a review question.
**How it works now:** `trg_transfer_groups_on_profile_delete`, a BEFORE DELETE trigger on
`profiles`, hands each group with other members to its longest-standing remaining member (the
first `member_ids` entry that isn't the leaver — the array is append-ordered) and drops the leaver
from the array. It runs BEFORE the row dies, so the FK no longer points at it and the cascade never
reaches the group. **A TRIGGER, not edge-function logic, on purpose**: it is then true for every
deletion path — the app's flow, an admin API delete, a manual SQL delete, a caller that doesn't
exist yet. A group where the leaver is the SOLE member is deliberately left to the cascade.
**The creator can still choose to destroy instead** — and they had no way to say so before, because
**there is no delete-group UI anywhere in the app** (only an unused `Group creator can delete` RLS
policy). The delete-account modal now lists the affected groups and offers hand-over (default) or
delete. The choice reaches the edge function as `{ deleteGroups: true }` — **safe to accept from
the body BECAUSE IT NAMES NOTHING**: it selects a policy for the caller's own created groups,
resolved from their own token, and can never reach another user's group. Anything that named a
group id would be an authorization hole.
**The image half is the part that is easy to get wrong.** A group that is about to disappear (sole
member, or an explicit delete) takes its `{groupId}/` objects with it, and once the rows are gone
NOTHING knows those paths — so `handleCreatedGroups` sweeps them FIRST, while the rows still name
them. That is the opposite ordering to the client's own group-image cleanup, and both are right:
there the risk is a live post with a dead image, here the row is guaranteed to die and the only
risk is an unreachable file.
**The trigger had to act as the departing creator** for the same `auth.uid()`-is-NULL reason as
`remove_user_from_all_groups` — `enforce_group_creator_manages` would otherwise refuse the
membership rewrite. Claims are saved and restored so the impersonation cannot leak into the rest of
the cascading transaction. Verified in a rolled-back transaction: shared group survived, ownership
moved to the other member, dead creator dropped from members, **the other member's post survived**,
solo group still deleted. Sim: `pw_deleteaccount` §5 (choice offered, default sends false, choosing
delete sends true, no owned groups → no choice); red-proofed by removing the UI and the body.
**CORRECTED Dec 13 2026, by reading the live schema: reports SURVIVE account deletion.** Both
`reports.reporter_id` and `reports.reported_user_id` are `ON DELETE SET NULL` (nullable), and
neither the client's delete loop nor the `delete-account` function touches `reports`. So a deleted
account's reports stay with the person's link removed — which is what Instagram, Reddit and Discord
do (keep the moderation record, drop the identity). The earlier "reporter_id CASCADES" line was
written from memory and was wrong.
**★ AND REPORTS NOW KEEP THE EVIDENCE (Dec 14 2026, Mo: "do what popular apps do").** A BEFORE
INSERT trigger, `reports_snapshot_evidence` (SECURITY DEFINER, EXECUTE revoked), fills
`content_snapshot` (post/group-post caption, image url, workout name; for a reported conversation
the newest 30 messages BETWEEN THE REPORTER AND THAT PERSON only; the reported profile's
username/name/bio/avatar), `reported_username`, and `reported_user_ref` — a plain uuid copy with NO
FK, so it survives the `SET NULL`. Server-side on purpose: the client can neither forge nor omit
it, and **the trigger derives `reported_user_id` from the post/group post itself**, so a forged
claim is corrected (proven: a report naming the reporter as the reported user was rewritten to the
post's author). Each part has its own exception block and the report always lands even if a
snapshot step fails — the first cut had ONE block and a typo (`m.at` on a jsonb) silently cost the
message AND profile snapshot together; the probe that caught it is the reason it is now three
blocks. Clients still have no SELECT on `reports` (verified: `permission denied` as authenticated).
Known limit: image FILES are still deleted with the account (only their URLs survive), because
SQL cannot copy storage objects. privacy.html says reports and a copy of the reported content are
kept, and that deletion is in-app (it used to say "email us, 30 days").
**Superseded note, kept for the reasoning:** Deleting a group CREATOR's account
deletes the group and, via `group_posts.group_id`, **every other member's posts in it**. That is
data loss for other people, not a privacy requirement — privacy only demands the creator's own rows
die. Blast radius TODAY is effectively zero (2 groups: one is Mo's own with 0 posts by others; the
other belongs to a demo persona whose password is random and unrecoverable, so it can never run the
flow). There is also a storage consequence: group images key on `{groupId}/`, so once those rows
cascade away nothing knows the paths and they orphan permanently — the leak just closed, reopened
by another route. Options are cascade-as-is / transfer ownership to the oldest member / soft-orphan
with a nullable `created_by`. **Not changed unilaterally**: it is a product decision, and whichever
is picked, the other-members' group-image orphan must be handled in the same change.

## ★ The audit that found MY OWN fix inert (Aug 29, 2026) — order beats intent
A cold-context audit of the settings-race generalisation found the guard was **inert for one of
its four fields**. `bodyType`'s base key sat AFTER the `recent` spread in the same object literal,
and **later keys win**, so the stale server value still overrode a just-made edit — the exact race
the commit claimed to close, still live. `unit`/`theme`/`strengthSex` were all declared above the
spread and were genuinely fixed; only this one was ordered wrong. **When a guard works by
overriding a value, its POSITION is the guard.**
**And `sim_settingsrace` shipped green on that build**, because it asked whether a field is
MENTIONED in the recent branch, not whether the mention takes effect. It now asserts the effective
order too. That check needed THREE attempts, each a different flavour of the same disease:
(1) it grabbed the store literal with a `setStore(prev =>` regex that matched the FIRST such call
anywhere in the file — a different component entirely — found no spread, and passed trivially;
(2) scoped correctly but tested "the guard claims this field" against everything from the spread to
the end of the literal, so three unrelated fields matched their own base keys and it flagged them;
(3) anchored on `const recent = sameUser` (unique) and scoped the claim test to the `if (recent)
return { … }` block alone. Red-proofed on the real defect: it names `bodyType`.
Other findings from the same audit, all fixed: **`Back Extension (Machine)` carried
`["Biceps","RearDelts","Forearms"]`** — byte-identical to `Assisted Pull-Up (Machine)`, a
copy-paste from the row block, so every machine back-extension session minted phantom half-sets of
three unrelated muscles (now `["Glutes","Hamstrings"]`, matching its two correctly-modelled
siblings); the Clear-all confirm read **"1 logged workout use them"** at n=1; and the custom-exercise
`onConfirm` derived its next list from the render-time `store`, which was harmless as a synchronous
one-tap action and became a real window once a confirm sheet sat in the middle of it — it computes
inside the `setStore` updater now.
**Open product questions the audit raised and did NOT act on** (they are training-science calls,
not bugs): **Traps is credited by 68 exercises**, the most in the app, including all three FRONT
RAISE variants — pure isolation, the closest analog to the flies→Shoulders case Mo already ruled
on. And **all 17 quad squat/leg-press variants credit both Hamstrings and Calves**, so a 4-movement
quad day mints ~2 phantom hamstring sets. Same shape as the shoulder over-count; worth asking Mo
before changing, since squat→hamstring credit is genuinely debated.

## ★★★ THE BUG CLASSES THAT REPEAT — and what now catches each (Aug 28-29, 2026)
Mo asked the right question after a run of findings: *which of these could be somewhere else?*
The answer, measured rather than guessed, is that TWO classes were never one-offs, and both are now
mechanically checked. Read this before concluding a fix is complete — "the one field that didn't
get the guard" has now happened THREE times in this file's history.
- **★ CLASS 1: ONE GUARD THAT DIDN'T GET COPIED.** A field gets a correctness guard; its neighbours
  with the identical shape don't. Instances: the sign-out audit (seven fields had the
  `currentUserId` fallback without the guard); `notificationPrefs` (the last field with the
  optimistic-write shape and no settings-race guard); and then **generalising that one found FOUR
  more** — `unit`, `theme`, `strengthSex`, `bodyType`, all `setStore` + immediate `profiles` PATCH,
  all server-preferred on reload, none stamping `_lastSettingsEditAt`. **`theme` is the most
  visible bug this project has had**: choose dark, and a foreground refresh landing before the
  write flips the WHOLE APP back to light. All self-heal on a later load, which is exactly why
  nobody reports them. Guard: **`sim_settingsrace`** enumerates every `profiles` PATCH that sits
  near a `setStore` and asserts each field is either in `loadUserData`'s `recent` branch or named
  in an EXEMPT list *with a reason*. A new toggle added without protection FAILS the battery.
  Red-proofed two ways (drop one field; delete the whole guard block).
  **Its own first draft could not see the bug it was written for**: an 8-line lookback missed
  `notification_prefs`, because the comment documenting that very fix pushed the `setStore` out of
  range. Widened to 22. When a detector comes back clean, check it can still see the original.
- **★ CLASS 2: A TEST THAT CANNOT FAIL.** Four in two days, each looking like a clean green:
  (a) a `visibilitychange` fired inside the **30s foreground-refresh throttle** — a silent no-op, so
  the check passed against the broken build; (b) a Playwright **catch-all route registered AFTER**
  the specific one, so every call got the generic 200 and the "bad code" case passed vacuously
  because `[]` happens to be that reply; (c) a fixture seeded into localStorage only, so the screen
  never rendered and "zero redeem calls" was true merely because **nothing had happened**;
  (d) a colour compared across a **theme switch**, which repaints everything, so it failed for a
  reason unrelated to the thing under test. The standing rule is unchanged and now has four more
  scars: **a new check must be shown to go RED against the old code**, and if red-proofing is
  awkward, that is itself the finding. Corollary learned here: **restoring a file from a scratch
  copy does NOT rebuild `dist`** — the red-proof and the "fixed" run then measure the same stale
  bundle, and the two results silently swap.
- **CLASS 3: A GUARD THAT STOPPED COVERING THE CODE.** Three instances (`sim_undef` losing the
  engine split; `sim_designscale` blind to all of `src/lazy/`; and the same check unable to see SVG
  `font-size` ATTRIBUTES because it only swept style objects). Fixed structurally via
  `build/source_files.mjs`, but the lesson generalises past file paths: **a property can appear in
  more than one syntax, and sweeping one is not sweeping the other.**
- **CLASS 4: A NUMBER OR PALETTE THAT ENCODES NOTHING.** `DAY_COLORS`, then its surviving twin
  `DAY_CARD_COLORS` on the landing screen, then six lime numbers on the Body Battery sheet. No
  automated check exists and none is proposed — these were all found by LOOKING at a screenshot.
  That is the honest state of it: the container/type measurements were good at pointing at screens
  and bad at diagnosing them, and every real finding of the design pass came from reading the
  rendered screen afterwards.

## The impeccable design skill (installed Aug 18)
`.claude/skills/impeccable/` — a third-party design skill pack (Apache-2.0, pbakaus/impeccable),
invoked explicitly as `/impeccable`. **Its detector is the part that has actually earned its keep**:
`npx impeccable detect src/` is read-only, needs no install, and found a genuine survivor of a
COMPLETED pass — a fifth progress bar still animating `width` after the scaleX conversion. Run it
before a submission build. Two things to know before acting on its output:
- **It was vendored from GitHub, not installed.** `npx impeccable install` downloads its bundle
  from `impeccable.style`, which the sandbox egress proxy blocks (HTTP 403). See
  `.claude/skills/impeccable/VENDORED.md` for the update recipe. **Its hooks are deliberately NOT
  installed** — a `PostToolUse` hook on every Edit/Write plus a `Stop` deep pass would run design
  work on every change to a 25k-line file, unrequested and invisible in a diff.
- **Its rules are generic, and this file outranks them.** Of 18 findings on Seshd, one was a real
  bug; the four `borderLeft: 4px solid` "AI tell" hits carry SET TYPE and MUSCLE GROUP meaning, not
  decoration, and the nine overshoot easings are a deliberate press-feedback family. It also flags
  Inter and the containment question — both already parked by Mo. Check a finding against the
  Conventions above before changing anything.

## Code-splitting (`src/lazy/`) — Aug 20, 2026, all 8 originally-identified candidates DONE
`App.jsx` is still THE app (this file's opening line still holds) — `src/lazy/` holds a handful of
screens/modals pulled out ONLY so they load on demand instead of shipping in the eager bundle for
every session. Eight done: `Onboarding` (shown once ever per user), `WrappedModal` (+ its
`buildWrappedSVG`/`wrapStorySVG` helpers — rarely opened), `AICoachModal` (a big embedded fallback-
program library, only needed if the live AI call fails), `ProgramBuilder` ("Build Your Own", opened
only when a user picks it over a template), `GroupDetail` (opened only from a specific group),
`DiscoverScreen` (not the default landing tab — carries `GroupsScreen`/`FriendsActivityScreen` as
still-App.jsx-resident dependents, see the scope note below), `AuthScreen` (never rendered for an
already-signed-in session — the highest never-touched fraction of the eight, since a Keychain
session persists across launches), `EditHistoryModal` (opened only from a History row's edit
action; the one with the highest correctness stakes — see its own ReferenceError history above its
definition — so its extraction leaned harder on Playwright verification than the others).
**Result: the main chunk went 997KB → 726.81KB (27.1% smaller, gzip ~268KB→~189KB)**, plus eight
on-demand chunks (8-22KB each, ~112KB total) that most sessions never fetch at all. Each one was
verified with the full 49-sim + 46-Playwright battery and published as its own OTA bundle before
moving to the next — no batching, matching the standing one-change-verify-commit workflow rule.
**The pattern, precisely:**
1. Catalog every non-prop identifier the component/helpers reference (grep the body for capitalized
   and camelCase names, cross off local vars/props) — this IS the import list for the new file.
2. If an identifier is used ONLY by the thing you're extracting, move it into the new file too
   (`buildWrappedSVG`/`wrapStorySVG` did this). If it's shared with other call sites elsewhere in
   App.jsx, it stays in App.jsx and gets `export` added — never duplicate a shared helper into a lazy
   file, and never move something with a documented cross-reference (PROGRAM_TEMPLATES stays in
   App.jsx on purpose — see its own ReferenceError history right above its definition).
3. In App.jsx: delete the extracted body, replace with `const X = lazy(() => import("./lazy/X.jsx"))`.
4. Wrap every call site in `<Suspense fallback={...}>`. Simple conditional-render call sites
   (`{show && <X/>}`) are trivial. **A component that's UNCONDITIONALLY mounted for its own exit-
   animation timing (the `<Sheet>` pattern) is not** — naively lazy-loading it fetches the chunk on
   every mount of its PARENT regardless of whether it's ever opened, which defeats the entire point.
   `AICoachModal` hit this: fixed with a `hasOpenedAICoachRef` that flips true (and stays true) on
   first genuine open, gating whether the lazy JSX renders at all, so the import only fires once
   real intent exists and the component still stays mounted afterward for Sheet's own close timing.
5. **Check for export collisions before trusting esbuild's quick check.** Several pure functions
   already have a bulk `export { a, b, c, ... }` statement (~line 5759, there for the jsdom sim
   harness) — adding `export` to the function's own declaration too is a duplicate-export SyntaxError
   that only `npm run build` (the real bundler) catches; the fast `esbuild --bundle --packages=external`
   compile check used for JSX-only sanity does NOT resolve cross-file imports and will not see this.
   This is the same "esbuild isn't the real build" trap the JSX-warning gotcha describes — for any
   change touching `src/lazy/`, `npm run build` is not optional, it's the only check that agrees with
   what actually ships.
6. Rebuild, confirm the new file shows as its own chunk in the `npm run build` output (not folded
   back into `App-*.js`), run the full battery (`node build/run_sims.mjs --pw`) — `sim_undef` walks
   App.jsx's own scopes but can't see a broken cross-file import, so the REAL Vite build succeeding is
   the load-bearing check here, same as step 5.
**A third real gotcha, hit on `DiscoverScreen`, beyond the two already listed above (the
always-mounted-Sheet case, the bulk-export collision): a module-level MUTABLE `let` (the
`_trackerSubTab`/`_discoverSubTab` sub-tab-memory pattern) can be READ across a lazy-file boundary
via a bare `export let`, but not WRITTEN — ESM import bindings are read-only from the importing
side even when the exporting module's own `let` is mutable. Reassigning an imported binding is a
SyntaxError. Fixed with a getter/setter pair (`getDiscoverSubTab`/`setDiscoverSubTabValue`) instead
of a bare export; use the same pattern for any future lazy file that needs to touch a module-level
mutable value.
**Scope calls made along the way, worth knowing before extending any of these further:**
`GroupsScreen` and `FriendsActivityScreen` are used exclusively by `DiscoverScreen` — by the
"move it if exclusive" rule above they COULD have moved into `DiscoverScreen.jsx` too for more
savings, but were left in App.jsx (exported) instead to keep that extraction's blast radius
contained, the same tradeoff made for `ExercisePickerSheet` during the `ProgramBuilder` extraction.
Both remain valid future extraction targets on their own, independent of Discover.
**Remaining candidates, if this gets picked up again** (none carry the urgency the original eight
did — this was the full list from the initial size/frequency survey): `ProfileScreen` (1316 lines,
but it's a bottom-tab screen visited almost every session, so the frequency case for lazy-loading
it is weak — likely NOT worth it), `GroupsScreen`/`FriendsActivityScreen` (see above), `PostCard`/
`SetRow`/other high-reuse components (NOT candidates — they render on the critical path across many
screens, extracting them would only add Suspense overhead for no on-demand benefit). The bigger
remaining lever for bundle size at this point is likely `bodyMapData.js` (258KB) — rather than
further App.jsx screen extraction. **Checked Aug 25: this is already done.** `loadBodyMapData()`
(top of App.jsx, near `useBodyMapData`) uses a real `import("./bodyMapData.js")` inside a
promise-cached loader, consumed only through the `useBodyMapData()` hook — confirmed in the build
output too (its own chunk, no `modulepreload` for it in `dist/index.html`, no static importers
anywhere in `src/`). This note previously called it "already its own chunk via a static import,"
which was wrong — it was already dynamic. Nothing left to do here.

## The engine split (`src/engine/`) — started Aug 27, 2026
`App.jsx` is still the app, but the PURE LOGIC is moving out into plain modules. This is NOT the
`src/lazy/` work — that was about bundle size (load on demand). This is about turning a class of
silent runtime bug into a build failure: in one 23k-line file with no linter and no types, a name
that binds to nothing compiles clean and only throws when that line runs, into a swallowing catch
(`PROGRAM_TEMPLATES` killed every new signup for twelve days; `todayMs` meant the Weekly Review had
never once run). Across a module boundary the same mistake is a `npm run build` error. That is the
whole point — it is not tidiness.
**Done so far:** `src/engine/core.js` (**10** leaf primitives — `IS_DEV`, `devWarn`, `devError`,
`dateKeyOf`, `dateFromKey`, `workingDone`, `dKey`, `cvt`, `LBS_PER_KG`, `LBS_TO_KG`; imports
NOTHING, keep it that way), `src/engine/health.js` (42 symbols: recovery, Body Battery, sleep, HRV,
activity), `src/engine/workout.js` (27 symbols: volume/set counting, 1RM, PR detection,
progression, training load), `src/engine/exercises.js` (21 symbols, 14 exported: the exercise
library + name resolution; a LEAF importing nothing) and `src/engine/strength.js` (21 symbols,
8 exported: strength score, per-muscle strength vs standards, weekly muscle volume, muscle
readiness, days-since-trained; imports core+exercises+workout, NOTHING from health — the extractor
asserts that layering rather than assuming it). **App.jsx 23,095 → 19,726 lines.** Layering is
strictly one-way: core and exercises import nothing, everything else imports only downward,
App.jsx imports all of them. Round 5 added `src/engine/plates.js` (9 symbols, 3 exported: bar &
plate maths, the IWF/IPF colour code, warmup generation) and `src/engine/insights.js` (7 symbols,
4 exported: streaks, progress-insight cards, PR-event reconstruction), and moved `uid` to core
(**App.jsx → 19,329**). `buildCoachContext`/`generateWeeklyReview` were DELIBERATELY left behind:
their closure drags in the HealthKit auth chain and the AI endpoint — a "pure-looking" function
whose closure reaches device or network config is glue, not logic, and the closure blowing up like
that is the tell.
`dKey` is a thin today-default wrapper over `dateKeyOf` and was moved AS-IS rather than
consolidated — merging them is a behaviour change (`dateKeyOf(undefined)` is an Invalid Date) and
must not ride along inside a mechanical move.
**The method, and it matters — do not do this by reading:**
1. **Compute the dependency closure from the AST**, not by eye. Parse the JSX-transformed file with
   acorn, build the top-level symbol table, take the transitive closure of the seeds, then split it:
   referenced ONLY from inside the closure → MOVE (becomes module-private); referenced from outside
   too → it is a shared primitive and belongs in a LOWER module that both import. That last rule is
   what avoids a circular import between a 20k-line file and its own helpers — which behaves
   differently under Vite than under esbuild and is not worth discovering later. It also found that
   23 of the health symbols (`softCap`, `medianOf`, `nightKeyOf`, `READY_TO_PUSH`, the tuning
   constants) are used by nothing else, so they became genuinely private rather than just relocated.
2. **Move the comment block above each function with it.** They are this repo's real documentation.
   A block separated from its function by an intervening comment will be missed by a mechanical
   move — `dateKeyOf`'s consolidation history was left orphaned in App.jsx exactly that way.
3. **Strip a leading `export ` from any moved declaration** — each module ends with ONE bulk
   `export {}`, and a declaration that also exports itself is a duplicate-export SyntaxError. The
   fast `esbuild --bundle --packages=external` check does NOT resolve cross-file exports and will
   not see it; only `npm run build` does. Three core primitives were exported this way.
4. **Grep `src/lazy/*.jsx` for the moved names.** Those files import shared helpers FROM App.jsx, so
   moving one breaks them. Point them at the new module rather than re-exporting through App.jsx —
   App.jsx being the universal hub is the thing this work exists to reduce.
5. **The bulk sim-harness `export {}` needs care.** There are TWO top-level `export {}` statements
   in App.jsx (the small `hydrateFromNative` one and the ~46-name sim list) — target by SIZE, never
   by first match. A moved symbol App.jsx still uses stays in the list (an imported binding can be
   re-exported); one it no longer uses must move to `export { … } from "./engine/…"` INSTEAD of the
   list, or it is exported twice.
6. **Verify the move was semantically identical rather than assuming it.** A cold-context audit
   re-parsed both revisions and compared all 51 declarations whitespace-normalised: 0 body diffs, 0
   lines lost, 0 duplicated. Worth doing on every module — the failure mode of a bulk move is silent.
**★ AND THE ONE THAT NEARLY GOT AWAY: A SCAN THAT STOPS COVERING CODE AS THAT CODE MOVES IS WORSE
THAN NO SCAN, BECAUSE THE GREEN TICK STILL APPEARS.** `sim_undef`'s target list was
`["src/App.jsx", ...src/lazy/*.jsx]`, so the moment 1,500 lines of the most-simulated code in the
repo left App.jsx, the standing guard for the dominant ReferenceError class silently stopped
watching them — and still reported PASS. It globs `src/engine/*.js` now and reports 13 files, not
11. **Any future extraction must check the guards still reach the code**, not just that they pass.
**★ ROUND 2 FOUND THE MIRROR OF ROUND 1'S COMMENT BUG, AND BOTH DIRECTIONS ARE REAL.** Round 1
LEFT a block behind (`dateKeyOf`'s consolidation history stayed in App.jsx while the function
left). Round 2 CARRIED ONE ALONG: a 12-line "HEALTHKIT / Body battery" section banner had been
stranded above the ACWR constants by round 1 — the health code it described moved out from under
it — so round 2's contiguous-leading-comment sweep attached it to `trainingLoadRatio` and
`workout.js` ended up announcing that the acute:chronic workload ratio was about the Capacitor
health plugin. **After each round, read the comment at the TOP of each moved block and ask whether
it describes the thing underneath it**; a mechanical sweep cannot tell a belonging comment from an
adjacent one, and a stranded banner from the previous round is exactly what it will grab.
**★ GUARD COVERAGE IS NOW STRUCTURAL — `build/source_files.mjs` IS THE ONE LIST, AND EVERY
SOURCE-LEVEL GUARD ENUMERATES THROUGH IT.** Blindness had happened twice, both times silently:
`sim_undef` lost 1,500 lines to the engine split (round 1 caught it), and `sim_designscale` +
`sim_a11y`'s button scan had been blind to ALL TEN `src/lazy/` screens since the Aug 20 code-split
— ~290 `fontSize` literals and ten files of real UI policed by nothing, both printing PASS
throughout. Measured before widening: the unwatched files were CLEAN (no half-pixels, nothing under
10px, no retired radii, no unlabelled icon-only buttons), so nothing had actually slipped through —
but that was luck, not the guard working. Coverage went `sim_designscale` 1 → 14 files and
`sim_a11y` 1 → 11. All five (`sim_undef`, `sim_designscale`, `sim_a11y`, `sim_deadui`,
`sim_accentbutton`) now call `jsxFiles()` / `allSourceFiles()` instead of hardcoding a path, so a
file MOVE can never drop out of a guard's reach again and a new source directory is ONE edit rather
than five. **Two hardcoded paths deliberately remain and are correct**: `sim_a11y` reads `THEMES`
and `sim_platecolors` reads `plateColor`, both of which exist only in App.jsx. Each guard was
re-red-proofed AFTER the centralisation (a half-pixel and a retired radius injected into a lazy
file, a free identifier into an engine file, an unreachable component into a lazy file) — a widened
guard that cannot fail is worse than no guard. **Worth recording: the first a11y red-proof attempt
FAILED to go red** — stripping an `aria-label="Back"` proved nothing, because that button is not
*provably* icon-only under the scanner's conservative rules. A clean `a11y_scan` run means "no
PROVABLE misses", not "certainly zero", exactly as its own comment claims. **An audit then closed
the list's own escape hatch: `listDir` returned `[]` for a missing directory**, so renaming
`src/lazy/` would have shrunk every guard back to blindness while all five kept printing PASS —
the exact disease the file exists to cure, concentrated in one place. It THROWS now on a missing
or empty directory (red-proofed: `mv src/engine` aside → exit 1 naming the dir); retiring a
directory means editing the list in the same commit. And the red-proof of the red-proof: checking
that exit code through `node … | tail` reported tail's 0, not node's 1 — the documented PIPESTATUS
trap, hit while verifying the fix for a guard-blindness bug. Never gate on a piped exit code.
**★ ROUND 3 HIT BOTH COMMENT-TRAP DIRECTIONS AT ONCE, WHICH IS WHAT A STRANDED BLOCK GUARANTEES.**
`src/engine/exercises.js` (21 symbols → 14 exported: the 292-entry `EXERCISE_DB` plus the whole
name→muscle/region/equipment/secondaries resolution layer). It is a LEAF — imports nothing, like
core.js. App.jsx 20,958 → 20,420. The audit's one real defect: `daysSinceMuscleTrained`'s doc block
was carried INTO the module AND attached to the wrong function (`_cleanMuscle`), leaving the
function it documents bare in App.jsx. Root cause: that block was ALREADY stranded before round 3,
so the contiguous-comment sweep grabbed two unrelated blocks at once — a stranded comment doesn't
stay put, it migrates and mislabels. **Re-read the comment above each moved symbol AND check the
symbol it left behind still has one.**
**A MODULE-LEVEL STATEMENT IS NOT A DECLARATION, AND THE RANGE-FINDER ONLY TRACKS DECLARATIONS.**
`EXERCISE_DB.forEach(...)` builds the `_muscleExact`/`_muscleNorm` indexes at import time and was
captured only because it happens to sit between two declarations. It survived — verified as the
only module-level ExpressionStatement in any of the five removed regions, and proven by importing
the module in bare Node (292 exact / 260 norm entries built) — but it survived by luck. **Sweep the
moved region for non-declaration statements before trusting a range-based extraction.**
**EXPORT ONLY WHAT IS IMPORTED.** Round 3 first exported all 21 symbols; the audit cut it to the 14
anything actually imports. Beyond tidiness, `_customExercises` is a mutable `let` — exporting it
invites the read-only-import-binding trap, and keeping it private means the only way to write it is
`setCustomExerciseRegistry`, so a stray direct assignment is a hard error rather than a silent
no-op.
**★ DO NOT RUN A COLD-CONTEXT AUDIT CONCURRENTLY WITH THE BATTERY.** Round 3's first battery run
reported **20 FAILING Playwright suites** — all 50 sims green, failures a contiguous ALPHABETICAL
block from `pw_prunwind` to the end. That is the server-death signature, not 20 regressions: the
audit agent had to BUILD in order to check anything, and a concurrent build disturbs the `dist/`
the battery is serving on :8199. Telling the agent "don't run the battery" is not enough — building
alone is sufficient to break it. Run the audit BEFORE or AFTER, never alongside, and treat a
contiguous alphabetical tail of failures as infrastructure until proven otherwise.
**Round 4 (strength.js) was the first mechanically CLEAN move — every earlier round's trap was
pre-checked instead of audit-found** (statement sweep before extracting, comment integrity at both
ends of every seam, layering asserted in the extractor, all 21 symbols AST-identical). The audit
still earned its keep on three trims: the extract script exported all 21 symbols while the header
promised 13 privates (trimmed to 8 — write the export list from the PUBLIC set, never from the
full move list); the dependency-needs regex counted a COMMENT mention of `EXERCISE_SECONDARIES` as
a reference and minted a dead import in two files (the closure itself walks the AST and ignores
comments, but the import-needs check ran a bare regex over raw body text — strip comments first);
and a doc block glued above `strengthScoreHistory` carried `computeStrengthScore`'s contract in its
first four lines — a PRE-EXISTING mis-attachment carried verbatim. A glued block reads plausibly at
both ends; read it to the END before trusting it.
**★ ROUND 5'S BUG CLASS WAS THE CLOSURE TOOL'S OWN BLIND SPOT: IT READS App.jsx ONLY.** It
declared `calcStreak` and `uid` "referenced by nothing" while six `src/lazy/` files import them —
the build's MISSING_EXPORT errors caught it, which is the split working as designed, but grep
`src/lazy/` for every moved name BEFORE trusting a privacy call. Same round: re-pointing
`sim_platecolors` at plates.js broke its THEMES checks because ONE `src` variable served two
files' worth of assertions (split into `src` + `platesSrc`, each with a loud throw); and its
one-definition check silently became one-copy-tolerant when the canonical map left App.jsx —
`<= 1` was written when the canonical copy lived there, so a reintroduced modal copy would have
counted 1 and PASSED (tightened to `=== 0` in App.jsx + `=== 2` in plates.js, red-proofed). The
audit also found `PlateCalcModal` carries its own pre-existing local `PLATES_LBS`/`PLATES_KG` +
`calcPlates` — older than round 5, never consolidated. **Consolidated Aug 28**: the modal's local
copy was byte-for-byte the canonical two-sided algorithm, and `calcPlatesPerSide`'s
`barWeightOverride` parameter fit its bar-type selector exactly; boundaries (empty/NaN target,
target == bar, leftover attachment) diffed identical before cutting. Verified by DRIVING the
modal: 225 on a 45 bar renders 2×45/side + Total 225, 226 shows the shortfall note. All three
probe drafts failed on PROBE bugs while the app was right each time (typed into the Custom BAR
input; hunted for a NumberPad the field doesn't use — TARGET is a real input whose grey "225" is
its PLACEHOLDER; asserted "+1×25", which is wrong arithmetic). Screenshot-and-look settled every
one — do that before ever "fixing" the app to satisfy a probe.
**The split is COMPLETE for now (rounds 1-5, Aug 27-28 2026).** What remains in App.jsx is state,
wiring, device/network glue and components — the parts we agreed to BRAKE, not extract. New
feature logic goes in a new `src/engine/` module (or the one it belongs to), not appended to
`AppInner`/`WorkoutTracker`. **Deliberately NOT next: `AppInner` (4,339 lines) and `WorkoutTracker` (3,591).** They
are 34% of the file and the growth is landing there (+336 / +410 since Aug 9), but what accumulates
in them is STATE and WIRING, which is exactly what makes extraction dangerous — and they are being
edited most weeks. Put a brake on their growth (new feature code goes in a new module) rather than
rewriting them mid-flight.

## Environment notes
- Dev machine: Windows + PowerShell, Node v24.15.0. Local repo `C:\Users\mohag\spotr`.
- Don't assume libraries are installed — check `package.json`. `@dnd-kit` is used (drag-drop reorder).
