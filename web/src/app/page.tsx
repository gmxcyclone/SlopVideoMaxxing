import { logout } from "./login/actions";

const steps = [
  {
    n: "01",
    title: "Ideate",
    body: "Trend-scraping agents brainstorm hooks, formats and scripts tuned for short-form feeds.",
  },
  {
    n: "02",
    title: "Create",
    body: "Generative video, voiceover and captions are stitched together into ready-to-post clips.",
  },
  {
    n: "03",
    title: "Post",
    body: "Clips are scheduled and published to your channels automatically, around the clock.",
  },
];

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center px-6">
      <nav className="flex w-full max-w-4xl justify-end pt-6">
        <form action={logout}>
          <button
            type="submit"
            className="rounded-full border border-foreground/15 px-4 py-1.5 text-sm text-foreground/70 transition-colors hover:bg-foreground/5"
          >
            Log out
          </button>
        </form>
      </nav>
      <section className="flex w-full max-w-4xl flex-col items-center pt-20 pb-20 text-center">
        <span className="mb-6 rounded-full border border-foreground/15 px-4 py-1 font-mono text-xs uppercase tracking-widest text-foreground/60">
          Fully autonomous · Coming soon
        </span>
        <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">
          SlopVideo<span className="text-fuchsia-500">Maxxing</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg text-foreground/70">
          AI videos autonomously ideated, created, and posted for you. Set it,
          forget it, watch the views roll in.
        </p>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <a
            href="https://github.com/gmxcyclone/SlopVideoMaxxing"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full bg-foreground px-6 py-3 font-medium text-background transition-opacity hover:opacity-85"
          >
            View on GitHub
          </a>
          <a
            href="#how"
            className="rounded-full border border-foreground/20 px-6 py-3 font-medium transition-colors hover:bg-foreground/5"
          >
            How it works
          </a>
        </div>
      </section>

      <section id="how" className="grid w-full max-w-4xl gap-4 pb-28 sm:grid-cols-3">
        {steps.map((s) => (
          <div key={s.n} className="rounded-2xl border border-foreground/10 p-6 text-left">
            <div className="font-mono text-sm text-fuchsia-500">{s.n}</div>
            <h2 className="mt-2 text-xl font-semibold">{s.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-foreground/65">{s.body}</p>
          </div>
        ))}
      </section>

      <footer className="w-full max-w-4xl border-t border-foreground/10 py-8 text-center text-sm text-foreground/50">
        SlopVideoMaxxing
      </footer>
    </main>
  );
}
