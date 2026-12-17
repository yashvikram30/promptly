# 5. Exercises and next steps

## Exercises (do them in this order)

**Warm-up (30 minutes each)**
1. Add a fourth tool, `delete_file`, with the same safety checks as `write_file`. Add it to `TOOLS` and `run_tool`. Decide: should the agent be allowed to delete `index.html`?
2. Add a new check to `review.py`: warn when a page has no `<title>` or no `<h1>`. Test it with a good and a bad site (see how `review.check_site` is called).
3. Make the model an environment variable (`GEMINI_MODEL`) with the current model as the default.

**Medium (a few hours)**
4. Show the token cost of each run in the UI (the backend already knows it).
5. Add a per-file diff view in History: click a file and see the changed lines.
6. Write tests for `tools.safe_path` and `review.check_site` with `pytest`. Include `../x`, `/etc/passwd`, `a\..\b` and an empty path.

**Hard (a weekend)**
7. Move the build lock out of memory into Postgres (a table with `user_id` and `expires_at`) so it works with several servers.
8. Make builds survive a refresh: store events in a table, return a run id, and let the UI re-attach to the run.
9. Write a small eval script: 10 prompts, run each, score with `review.check_site`, print a table of pass rate, tokens and seconds.

## Plan: guardrails and safety

What to learn first, then what to build.

**Learn**
- Prompt injection and indirect injection (text inside files or pages that the model reads).
- Output filtering vs input filtering, and why neither is complete.
- Content Security Policy, `connect-src`, and origin isolation.
- Rate limiting algorithms (token bucket, sliding window).

**Build, in this order**
1. **Input checks:** reject or flag prompts that ask for phishing pages, credential forms or malware. Start with a rules list, then try a small classifier model.
2. **Output checks:** scan generated JavaScript for risky patterns (`eval`, `document.cookie`, requests to unknown hosts, forms posting to other domains). Add them to `review.py` as new problems.
3. **Preview isolation:** a CSP inside the preview that limits `connect-src`, and eventually a separate preview domain.
4. **Limits:** per-minute rate limits on top of the daily token limit.
5. **Audit log:** a table of what each run did (tools called, files written, tokens), so you can investigate abuse.
6. **Tests:** a list of known bad prompts that must always be refused (a regression suite).

## Plan: RAG for context and history

**The problem today:** every step resends the whole chat and the agent re-reads whole files. Cost and latency grow with project size and conversation length.

**Learn**
- Embeddings and similarity search.
- Chunking strategies (by file, by function or section, with overlap).
- Vector stores (`pgvector` in the same Neon database is the simplest start).
- Retrieval quality: top-k, reranking, hybrid search, and how to measure it.
- Context window management: summarising old turns.

**Build, in this order**
1. **Summarise old chat turns** into a short memory and keep only the last few messages verbatim. This is the cheapest win and needs no vectors.
2. **Index project files** in chunks. A tool `search_project(query)` returns the top few chunks instead of the agent reading whole files.
3. **Index past messages and decisions** ("the user wanted a green theme") so long projects keep their context without resending everything.
4. **Measure:** run the eval set from exercise 9 before and after, and compare tokens, time and pass rate. If quality drops, tune chunking and k.

## Plan: more offerings on the same platform

Auth, token limits, Postgres, deploy and streaming are shared. A new offering needs only a system prompt, its own tools and a page.

- **Research agent:** tools for web search and fetching pages; output is a report with citations. New risk: fetched pages can contain prompt injection, so treat fetched text as data.
- **Slide deck agent:** tools to write slides as structured JSON; render in the browser; export to PDF or PPTX.
- **Open question to decide:** do offerings share one daily token allowance or each get their own?

## A reading order for the concepts above
1. Your course lectures on embeddings and RAG (when you reach them).
2. OWASP's list of top risks for LLM applications (prompt injection, insecure output handling, excessive agency).
3. The documentation of your model provider on tool use and context windows.
4. The `pgvector` README.
