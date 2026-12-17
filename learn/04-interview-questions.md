# 4. Interview questions about this project

Try to answer each one out loud first. Answers are short on purpose: say the core in two sentences, then add detail if asked.

## A. Walk me through it

**1. Describe Promptly in 30 seconds.**
A chat app where you describe a website and an AI agent builds it. The agent is a loop where a Gemini model calls three file tools. Progress streams to a Next.js UI over server-sent events, a checker reviews the result, every build is saved as a version, and one click deploys it to Vercel. It has Google login and a per-user daily token limit.

**2. What is an agent, as opposed to one LLM call?**
An agent runs a loop: the model chooses an action (a tool call), code executes it, the result goes back in, and this repeats until the model decides it is done. One LLM call is a single question and answer.

**3. What tools does your agent have, and why only three?**
`list_files`, `read_file`, `write_file`. Fewer tools means a smaller attack surface and fewer wrong choices for the model. It has no shell, no network access, and no deploy tool, so the worst it can do is write files in one project.

**4. What is your biggest design decision?**
The model never sees a project id. The code injects it into every tool call, so a confused or manipulated model cannot reach another user's data.

## B. Agents and LLMs

**5. How does tool calling work?**
You describe functions as JSON schemas. The model replies with a tool name and JSON arguments instead of text. You run the function, append the result as a `tool` message, and call the model again.

**6. What stops the agent from looping forever?**
A hard cap of 12 steps per round, a cap of two review rounds, and the daily token budget that stops a run when it is used up.

**7. What if the model sends invalid JSON arguments or an unknown tool?**
`run_tool` returns an error string as the tool result, so the model can see it and retry. It never crashes the run.

**8. Why is the system prompt not enough for safety?**
Prompts can be ignored or overridden by a user message (prompt injection). Real guarantees are in code: path validation, size limits, per-user queries and the token limit.

**9. What is prompt injection, and where could it hit you?**
Text that tries to give the model new instructions. Here the user message and file contents (which the model reads) could contain it. Impact is limited because the tools are limited, but a malicious prompt could still make the agent write harmful JavaScript. That is why the preview is sandboxed and why guardrails are in the future scope.

**10. Why a review loop, and why is it not an LLM?**
Models miss mistakes they could catch by checking their output. The checks we need (dead anchors, missing files, alt text, viewport) are deterministic, so plain Python is faster, free and never wrong in a creative way. I would use an LLM judge only for things code cannot check, like visual quality.

**11. How would you evaluate the agent?**
A fixed set of prompts, run automatically, scored by the same deterministic checks plus "does the page open" and "do links work". Track pass rate, tokens and time per prompt, and compare models or prompt changes. (This is future scope.)

**12. Why does cost grow so fast?**
Each loop step resends the whole conversation, and the agent re-reads whole files to edit them. Cost is roughly steps x context size. Fixes: trim history, retrieve only relevant files (RAG), cache, or use a cheaper model for simple steps.

## C. Streaming

**13. Why SSE and not WebSockets?**
Traffic is one-way (server to client) and short-lived. SSE is plain HTTP, simpler, works with proxies and rewrites, and needs no connection upgrade. WebSockets are for two-way, low-latency traffic.

**14. EventSource cannot POST. What did you do?**
Used `fetch` and read the response body as a stream, splitting on blank lines. It handles frames split across chunks, `\r\n` line endings and an unfinished last event.

**15. What happens if the stream fails halfway?**
The status is already 200, so we yield an `error` event with a short message and the UI shows it. The `finally` block still records tokens and releases the lock.

**16. What happens if the user closes the tab?**
The generator is cancelled, but `finally` still runs, so tokens are recorded and the lock is released. A build does not survive a refresh today; background jobs would fix that.

## D. FastAPI and backend

**17. What does `Depends` do?**
Runs a function before the route and passes its result in. `require_user` reads the cookie, finds the session and returns the user, or raises 401. Auth is written once.

**18. `def` or `async def` for routes?**
Plain `def` routes run in a thread pool, so blocking calls (a database query, an HTTP call) do not freeze the event loop. In an `async def` route, a blocking call would block everything.

**19. How do you create the database schema?**
`CREATE TABLE IF NOT EXISTS` at startup, so any empty database works. For a bigger team I would use migrations (Alembic).

**20. How do you keep one user from reading another's project?**
Every query filters by user id, routes call `owned_project` first, and a foreign project returns 404, not 403, so ids cannot be probed.

**21. How are tokens counted and limited?**
The API returns `usage.total_tokens` per call. We add it to a `usage_daily` row (user, UTC day) with an upsert. We check before a run and between rounds. A run can overshoot by one call because usage is only known afterwards.

## E. Auth and security

**22. Explain Google login in your app.**
Authorization code flow with PKCE. We send the user to Google with a random `state` and a PKCE challenge, stored in a short-lived cookie. Google returns a `code`. We verify `state`, swap the `code` (with the PKCE verifier) for the profile, then create our own session.

**23. Why store only a hash of the session token?**
If the database leaks, the hashes cannot be used as cookies. It is the same idea as hashing passwords, but the token is random and long, so a fast hash is fine.

**24. What do HttpOnly, Secure and SameSite do?**
HttpOnly: JavaScript cannot read the cookie, which limits XSS damage. Secure: only sent over HTTPS. SameSite=Lax: not sent on cross-site POSTs, which blocks most CSRF.

**25. How do you run untrusted JavaScript safely?**
In `<iframe sandbox="allow-scripts">` without `allow-same-origin`, so it gets an opaque origin: no cookies, no storage, cannot read our API responses. The backend preview route adds a `sandbox` CSP too.

**26. Is that enough?**
No. The page can still send requests to other sites, run heavy code or show a phishing form. I would add scanning of generated code, a `connect-src` CSP, a separate preview domain, and rate limits.

**27. What did you learn about `srcdoc` iframes?**
They have no URL, so relative links like `#menu` resolve against the parent page and load the whole app in the frame. I added a guard script that handles anchors and blocks other navigation.

## F. Data and design

**28. How does version history work?**
After a build that changed files we store a JSON snapshot with a content hash. Identical content is skipped, and we keep the newest 30. Diff stats are computed on read by comparing with the previous version. Restore snapshots the current state first, so it can be undone.

**29. Why Postgres on Neon instead of SQLite?**
SQLite is a file on one machine, and a Render container's disk is not durable. Neon gives a hosted database with connection pooling and branching, with a free tier.

**30. Why delete or cap versions at 30?**
To bound storage per project. A real product might store diffs instead of full snapshots, or move old versions to cold storage.

## G. Scaling and production

**31. Your build lock is in memory. What breaks at scale?**
With several workers or servers, each has its own dict, so a user could run several builds. Use a shared store: Redis (`SET key NX EX`) or a database row with an expiry.

**32. How would you let a build survive a page refresh?**
Run it as a background job: put the request on a queue, have workers run the agent and write events to a store (Redis streams or Postgres), and let the UI subscribe to that stream by run id.

**33. How would you handle 10,000 users?**
Horizontal API scaling, a queue and worker pool for agent runs, per-user and global rate limits, a shared lock and usage store, a paid model tier with provider-side rate-limit handling and retries with backoff, and monitoring (cost, latency, error rate).

**34. What is the free-tier cold start problem and your answer?**
The free Render service sleeps and takes about a minute to wake. We warm it while the user reads the landing page, keep `/health` free of the database for the platform check, and show a waiting screen that retries.

**35. What would you monitor?**
Tokens and cost per user and per run, run duration, error rate by type, review failure rate, deploy success rate, and cold start time.

## H. Reflection

**36. What would you do differently?**
Add tests and evals earlier, use migrations from the start, put runs behind a queue, trim context from day one, and scan generated code. I would also keep the Dockerfile `COPY` in sync automatically (or copy the whole folder).

**37. What was the hardest bug?**
Pick one from file 3 and tell it as: symptom, how you narrowed it, cause, fix, what you changed in your process. Good ones: the `srcdoc` anchor navigation (a browser quirk found with a minimal test page) or the Docker image missing a module (found in the host logs in a minute).

**38. What would you build next, and why?**
Guardrails and evals first (they make the system trustworthy and measurable), then RAG for context (it cuts cost), then more agents on the same platform.
