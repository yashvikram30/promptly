import Link from "next/link";
import Demo from "./demo";
import ThemeToggle from "./theme-toggle";
import Warmup from "./warmup";

// Where the main button goes. The studio sends signed-out visitors on to /login.
const START_HREF = "/studio";
const REPO = "https://github.com/yashvikram30/promptly";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marker";

function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`display text-2xl font-extrabold tracking-tight ${className}`}>
      promptly<span className="caret" aria-hidden="true" />
    </span>
  );
}

function StartButton({ children }: { children: React.ReactNode }) {
  return (
    <Link
      href={START_HREF}
      className={`inline-block rounded-lg border-2 border-night bg-marker px-6 py-3.5 text-lg font-bold text-night shadow-[5px_5px_0_0_var(--color-night)] transition-transform hover:-translate-x-px hover:-translate-y-px active:translate-x-[3px] active:translate-y-[3px] active:shadow-none ${focus}`}
    >
      {children}
    </Link>
  );
}

const TOOLS = [
  {
    name: "list_files",
    text: "See what is already in the project, so a second request edits the site instead of starting over.",
  },
  {
    name: "write_file",
    text: "Create or replace a file. It always sends the whole file, so a page is never left half written.",
  },
  {
    name: "read_file",
    text: "Open a file before changing it, and look at its own work afterwards.",
  },
];

const PROMISES = [
  {
    title: "It remembers the conversation.",
    text: "Say “make the header dark blue” and it edits your site. It does not rebuild it.",
  },
  {
    title: "Your projects stay yours.",
    text: "Every project belongs to your account. Nobody else can open it, preview it or deploy it.",
  },
  {
    title: "Nothing goes public until you click.",
    text: "The agent has no deploy tool. Press Deploy and you get a public link. Deploy again and the link stays the same.",
  },
];

export default function Home() {
  return (
    <div className="display bg-bg text-fg">
      <Warmup />
      {/* hero */}
      <section className="bg-ultra text-white">
        <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6 md:px-10">
          <Wordmark />
          <nav className="flex items-center gap-6 text-base">
            <a href="#how" className={`hidden text-peri hover:text-white sm:inline ${focus}`}>
              How it works
            </a>
            <a href={REPO} className={`text-peri hover:text-white ${focus}`}>
              GitHub
            </a>
            <ThemeToggle className="text-peri hover:text-white" />
            <Link
              href={START_HREF}
              className={`rounded-md border-2 border-white/80 px-4 py-1.5 font-semibold hover:bg-white hover:text-ultra ${focus}`}
            >
              Open studio
            </Link>
          </nav>
        </header>

        <div className="mx-auto grid max-w-7xl gap-14 px-6 pt-10 pb-24 md:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-12 lg:pt-16">
          <div>
            <h1 className="text-[clamp(3.4rem,8.4vw,7.2rem)] leading-[0.9] font-extrabold tracking-[-0.015em]">
              Type a sentence. Get a live website.
            </h1>
            <p className="mt-8 max-w-[34ch] text-xl leading-snug text-peri">
              Promptly is an AI agent that writes your site&apos;s HTML, CSS and JavaScript while
              you watch, then publishes it to a public link when you say so.
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
              <StartButton>Start building</StartButton>
              <span className="text-base text-peri">Static sites: HTML, CSS and JavaScript.</span>
            </div>
          </div>
          <Demo />
        </div>
      </section>

      {/* the agent */}
      <section id="how" className="scroll-mt-4">
        <div className="mx-auto grid max-w-7xl gap-12 px-6 py-24 md:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:py-32">
          <div>
            <h2 className="text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.95] font-extrabold tracking-[-0.015em]">
              Three tools. That is the whole agent.
            </h2>
            <p className="mt-6 max-w-[38ch] text-xl leading-snug text-fg/75">
              It can list, read and write files in your project. It has no shell, no web access and
              no view of anyone else&apos;s work. A run stops after 12 steps.
            </p>
          </div>
          <ul className="flex flex-col divide-y divide-fg/15 border-y border-fg/15">
            {TOOLS.map((t) => (
              <li key={t.name} className="grid gap-2 py-7 sm:grid-cols-[13rem_1fr] sm:gap-8">
                <code className="font-mono text-2xl font-semibold tracking-tight text-accent">
                  {t.name}
                </code>
                <p className="text-lg leading-snug text-fg/80">{t.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* what you control */}
      <section className="bg-soft">
        <div className="mx-auto max-w-7xl px-6 py-24 md:px-10 lg:py-32">
          <h2 className="max-w-[16ch] text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.95] font-extrabold tracking-[-0.015em]">
            You stay in charge.
          </h2>
          <div className="mt-16 flex flex-col gap-14">
            {PROMISES.map((p) => (
              <div key={p.title} className="grid gap-3 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
                <h3 className="text-[clamp(1.9rem,3.6vw,3rem)] leading-[0.98] font-bold tracking-[-0.01em]">
                  {p.title}
                </h3>
                <p className="max-w-[40ch] text-lg leading-snug text-fg/80 lg:pt-2">{p.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* closing */}
      <section className="bg-ultra text-white">
        <div className="mx-auto max-w-7xl px-6 py-24 md:px-10 lg:py-32">
          <h2 className="max-w-[14ch] text-[clamp(3rem,7vw,6rem)] leading-[0.92] font-extrabold tracking-[-0.015em]">
            Your first site is one sentence away.
          </h2>
          <div className="mt-10">
            <StartButton>Start building</StartButton>
          </div>
        </div>
      </section>

      <footer className="bg-night text-peri">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-base md:px-10">
          <Wordmark className="text-white" />
          <p>
            Built with FastAPI, Next.js and Gemini.{" "}
            <a href={REPO} className={`underline underline-offset-4 hover:text-white ${focus}`}>
              Source on GitHub
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
