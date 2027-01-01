import { Suspense } from "react";
import { connection } from "next/server";
import { ParetoExplorer } from "@/components/pareto-explorer";
import {
  SnapshotErrorBoundary,
  SnapshotFetchFailure,
} from "@/components/snapshot-boundary";
import { getModelsSnapshot } from "@/server/models";
import type { ModelSnapshot } from "@/lib/pareto";

async function loadSnapshot(): Promise<ModelSnapshot | null> {
  try {
    return await getModelsSnapshot();
  } catch (error) {
    console.error("Failed to load model snapshot", error);
    return null;
  }
}

async function SnapshotPanel() {
  await connection();
  const snapshot = await loadSnapshot();
  if (!snapshot) {
    return <SnapshotFetchFailure title="Model comparison" />;
  }
  return <ParetoExplorer snapshot={snapshot} />;
}

function SnapshotLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-4 rounded-2xl border border-white/10 bg-zinc-950/70 p-6 sm:p-8"
    >
      <p className="font-mono text-xs uppercase tracking-[0.22em] text-amber-300/90">
        Loading snapshot
      </p>
      <p className="text-lg font-medium text-zinc-100">
        Fetching the hourly OpenRouter model snapshot…
      </p>
      <p className="text-sm leading-6 text-zinc-400">
        Intelligence and pricing data are loaded on the server and cached for
        about an hour.
      </p>
      <div aria-hidden="true" className="space-y-2 pt-2">
        <div className="h-3 w-2/3 animate-pulse rounded bg-white/10" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.07]" />
        <div className="h-3 w-3/4 animate-pulse rounded bg-white/[0.07]" />
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-6 sm:px-8 sm:py-8 lg:px-10">
      <header className="flex items-center justify-between gap-4">
        <span className="font-mono text-sm tracking-tight text-zinc-200">
          pareto<span className="text-amber-300">/</span>ai
        </span>
        <span className="rounded-full border border-white/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-400">
          Hourly snapshot
        </span>
      </header>

      <main className="flex-1 py-10 sm:py-14">
        <div className="max-w-3xl">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-amber-300/80">
            Intelligence × cost
          </p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            The models worth{" "}
            <span className="text-zinc-500">paying for.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-zinc-400 sm:text-lg sm:leading-8">
            A Pareto frontier for language models. Every comparable model from
            OpenRouter becomes a point; the frontier connects the ones nothing
            else beats on both intelligence and weighted cost.
          </p>
        </div>

        <div className="mt-10 sm:mt-12">
          <SnapshotErrorBoundary title="Model comparison">
            <Suspense fallback={<SnapshotLoading />}>
              <SnapshotPanel />
            </Suspense>
          </SnapshotErrorBoundary>
        </div>
      </main>

      <footer className="flex flex-col gap-2 border-t border-white/10 pt-6 text-sm text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Server-rendered snapshot from OpenRouter with Artificial Analysis
          intelligence scores.
        </p>
        <p className="font-mono text-xs">pareto-ai</p>
      </footer>
    </div>
  );
}
