# Learn from Promptly

This folder teaches what we built and why, written for a developer who is new to FastAPI and AI agents.

## Read in this order

| # | File | What you get | Time |
|---|---|---|---|
| 1 | [01-how-it-works.md](01-how-it-works.md) | One request followed end to end, plus a map of every file | 15 min |
| 2 | [02-concepts.md](02-concepts.md) | The ideas behind it: agent loop, tool calling, streaming, OAuth, sandboxing, token limits | 30 min |
| 3 | [03-bugs-and-lessons.md](03-bugs-and-lessons.md) | Every real bug we hit, the cause, the fix and the lesson | 20 min |
| 4 | [04-interview-questions.md](04-interview-questions.md) | Questions an interviewer could ask about this project, with answers | 30 min |
| 5 | [05-exercises-and-next-steps.md](05-exercises-and-next-steps.md) | Small tasks to try, and the plan for guardrails and RAG | 10 min |

## The project in one paragraph

A user signs in with Google, creates a project and describes a site. The FastAPI backend runs an agent: a loop where a Gemini model calls three file tools until the site is written. Progress streams to the Next.js UI as server-sent events. A checker reviews the result and sends problems back for a fix. The files live in Postgres, the preview runs in a sandboxed iframe, every build is saved as a version, and a click deploys the site to Vercel.

## How to study this

1. Run the project locally (see the main README).
2. Read `01-how-it-works.md` with the code open: `agent.py`, then `tools.py`, then `main.py`.
3. For each concept in `02-concepts.md`, find the exact lines in the code that implement it.
4. Try to answer the questions in `04-interview-questions.md` out loud before reading the answers.
5. Do two or three exercises from `05-exercises-and-next-steps.md`.
