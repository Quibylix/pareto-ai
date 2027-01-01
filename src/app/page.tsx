const definitions = [
  {
    symbol: "Q",
    title: "Intelligence",
    body: "Artificial Analysis intelligence index. Higher is better.",
  },
  {
    symbol: "C",
    title: "Cost",
    body: "USD per 1M tokens, weighted by your input:output mix. Lower is better.",
  },
  {
    symbol: "A ≻ B",
    title: "Dominance",
    body: "A is at least as smart and no more expensive than B, and strictly better on one. Equal on both is a tie.",
  },
];

export default function Home() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-8 sm:px-10">
      <header className="flex items-center justify-between">
        <span className="font-mono text-sm tracking-tight text-zinc-200">
          pareto<span className="text-amber-300">/</span>ai
        </span>
        <span className="rounded-full border border-white/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-400">
          Scaffold
        </span>
      </header>

      <main className="flex flex-1 flex-col justify-center py-20">
        <div className="max-w-3xl">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-amber-300/80">
            Intelligence × cost
          </p>
          <h1 className="mt-5 text-5xl font-semibold tracking-tight text-balance sm:text-7xl">
            The models worth{" "}
            <span className="text-zinc-500">paying for.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-zinc-400">
            A Pareto frontier for language models. Every comparable OpenRouter
            model becomes a point; the line connects the ones nothing else beats
            on both intelligence and price.
          </p>
        </div>

        <section
          aria-label="Method"
          className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-3"
        >
          {definitions.map((item) => (
            <div key={item.title} className="bg-zinc-950/80 p-6">
              <span className="font-mono text-xs text-amber-300">
                {item.symbol}
              </span>
              <h2 className="mt-3 text-base font-medium text-zinc-100">
                {item.title}
              </h2>
              <p className="mt-2 text-sm leading-6 text-zinc-400">
                {item.body}
              </p>
            </div>
          ))}
        </section>

        <p className="mt-6 font-mono text-xs leading-6 text-zinc-500">
          Hourly OpenRouter snapshot · Artificial Analysis scores · Next.js
        </p>
      </main>

      <footer className="flex flex-col gap-2 border-t border-white/10 pt-6 text-sm text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
        <p>Scaffold only. The data pipeline and interactive chart come next.</p>
        <p className="font-mono text-xs">pareto-ai</p>
      </footer>
    </div>
  );
}
