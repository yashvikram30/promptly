# 3. Bugs we hit and what they taught us

Each entry: what you saw, the real cause, the fix, and the lesson. These are also good interview stories ("tell me about a hard bug").

---

## 1. Render crashed at startup: `ModuleNotFoundError: No module named 'review'`
- **Saw:** the deploy built fine, then the container restarted in a loop. The traceback ended at `import review` in `main.py`.
- **Cause:** the `Dockerfile` copies a fixed list of files (`COPY main.py auth.py agent.py ...`). We added `review.py` but not to that list. It worked locally because locally every file is on disk.
- **Fix:** add `review.py` to the `COPY` line.
- **Lesson:** "works on my machine" often means "the image is missing a file". After adding a module, check the Dockerfile. Reading the host's logs first found it in one minute. A cheap guard: a script that compares the local imports with the `COPY` list (we ran one by hand).

## 2. A menu link opened the whole app inside the preview
- **Saw:** clicking `Menu` in a generated site loaded `.../studio#menu` inside the preview frame.
- **Cause:** the preview uses `srcdoc`, which has no address. A link `href="#menu"` is resolved against the *parent* page's URL, so the frame navigated to the studio page.
- **Fix:** inject a small script into the preview. It catches clicks on `#anchor` links and scrolls inside the frame, blocks relative links and forms from navigating, and leaves `https:`, `mailto:` and `tel:` alone. We tested it in a real browser with a small test page.
- **Lesson:** `srcdoc` iframes have surprising URL behaviour. Reproduce the symptom with the smallest possible page before fixing.

## 3. Generated JavaScript could run on our own origin
- **Saw:** a TODO in the code: the backend `/preview/...` route served generated files directly. Opening that URL ran the site's JS on the API origin, where it could call our API with the user's cookie.
- **Fix:** the route now sends `Content-Security-Policy: sandbox allow-scripts` and `X-Content-Type-Options: nosniff`. The browser treats the page as a foreign origin. The in-app preview already used a sandboxed iframe.
- **Lesson:** untrusted content must never share an origin with authenticated APIs. A TODO comment about security is a to-do for real.

## 4. Switching projects stopped a build halfway
- **Saw:** start a build, click another project, and the first build died.
- **Cause:** one global chat state and one `AbortController`. Changing project reset both.
- **Fix:** a per-project session map in the UI (`sessions[projectId]`), so each project keeps its own messages, steps and controller. The backend gained a per-user lock so only one build runs at a time (409 for a second). A "Go to it" link jumps back to the running build, and Stop only stops the build you are looking at.
- **Lesson:** model your state by the real entity (the project), not by "the screen".

## 5. Every chat returned 500 after we added a token limit
- **Saw:** `Internal Server Error` on any message.
- **Cause:** `.env` contained `DAILY_TOKEN_LIMIT=` (blank). The code did `int("")`, which raises.
- **Fix:** a blank or invalid value falls back to the default (200000).
- **Lesson:** config values arrive as strings and are often empty. Parse them in one place with a safe default.

## 6. `no such table: projects`
- **Saw:** a 500 on creating a project, from the SQLite days.
- **Cause:** the table creation had not run on that database file yet.
- **Fix:** create tables at startup with `CREATE TABLE IF NOT EXISTS` so any fresh database works.
- **Lesson:** make start-up idempotent. The same rule later made the move to Postgres painless.

## 7. The API key did not load: `OPENAI_API_KEY: sk-...`
- **Saw:** "key not set" even though `.env` had a value.
- **Cause:** the file used a colon (`KEY: value`). `.env` needs `KEY=value`.
- **Fix:** change the separator. Check by **shape** (is it set, how long) instead of printing the secret.
- **Lesson:** `.env` is not YAML. And never paste keys into a chat or issue. One was pasted during this project, so it should be rotated.

## 8. Backslash in a string: `f'\'`
- **Saw:** a syntax error when checking `path[0] == '\'`.
- **Cause:** in Python, `\'` escapes the quote, so the string never closes.
- **Fix:** write the backslash as `'\\'`, or check with `path.startswith(("/", "\\"))`.
- **Lesson:** when a path check mentions both slash types, test it with real inputs (`../x`, `/etc/passwd`, `a\..\b`), not just by reading it.

## 9. A failure after streaming started looked like success
- **Saw:** the model API failed mid-run and the UI just stopped.
- **Cause:** once the first byte of a streamed response is sent, the HTTP status is already 200. An exception cannot change it.
- **Fix:** catch the error in the generator, log it, and yield an `error` event with a short, friendly message. The UI shows it and re-enables the input.
- **Lesson:** with streaming, errors are part of the protocol, not the status code.

## 10. The UI showed no progress during long steps
- **Saw:** a quiet chat for a minute, then the whole result at once.
- **Cause:** Gemini sends each tool call as one complete chunk, so there is nothing to stream token by token.
- **Fix:** stream *steps* (`Writing style.css`), show an elapsed-seconds counter, and group steps in a collapsible panel.
- **Lesson:** design the progress UI around what the provider actually emits.

## 11. The first request after idle took a minute
- **Saw:** a long wait, sometimes a failed request, after the site had been idle.
- **Cause:** Render's free plan sleeps and needs about a minute to wake.
- **Fix:** ping `/api/warm` while the user reads the landing page, a DB-free `/health` for the platform's health check, a waiting screen that retries on its own (with a dino game), and a clear "warming up" message.
- **Lesson:** you cannot remove a cold start on a free tier, but you can hide it and explain it.

## 12. Production build failed or pointed at the wrong backend
- **Saw:** the deployed UI could not reach the API, or the build needed a backend address.
- **Cause:** Next.js rewrites read `BACKEND_URL` **at build time**.
- **Fix:** the production build throws if `BACKEND_URL` is missing; local development defaults to `127.0.0.1:8000`. Documented in the README. Changing it needs a redeploy.
- **Lesson:** know which settings are read at build time and which at run time.

## 13. A user could use up the token allowance by clicking twice
- **Saw (design review):** two builds at once would double the spending and the load.
- **Fix:** the per-user lock (see 4) with a 900 second stale timeout.
- **Known limit:** the lock is in memory, so it needs a single process (see the interview questions on scaling).

## 14. A "bug" that was not a bug: half-width preview in a screenshot
- **Saw:** while taking README screenshots the preview looked half the size of its panel.
- **Cause:** headless Chrome renders sandboxed iframes in a separate process and the screenshot caught it half-composited. We **measured** the iframe (`752 x 840`, full size) before changing anything.
- **Fix:** none needed for the app. For the screenshots we launched Chrome with `--disable-features=IsolateSandboxedIframes`.
- **Lesson:** measure before fixing. Not every odd picture is a product bug.

## 15. Token cost grows quickly
- **Saw:** three builds in a row used about 90% of a 200k daily allowance, and the third edit ended after only reading files.
- **Cause:** every loop step resends the whole conversation, and the agent re-reads whole files to edit them.
- **Status:** not fixed. This is the case for context trimming and RAG (see file 5).
- **Lesson:** agent cost is roughly steps x context size. Watch both.

---

## Habits that paid off
1. Test with a throwaway database and spare ports. Never test against the real database.
2. Reproduce first, fix second, and re-run the same check after.
3. Keep secrets out of code, chat and screenshots (the screenshots use a demo user).
4. One commit per idea, with a message that says *why*.
5. Check the hosting logs before guessing.
