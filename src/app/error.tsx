"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center px-6 py-16 sm:px-10">
      <section
        role="alert"
        className="rounded-2xl border border-red-400/25 bg-red-950/20 p-6 sm:p-8"
      >
        <p className="font-mono text-xs uppercase tracking-[0.22em] text-red-300/90">
          Something went wrong
        </p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-100">
          Pareto AI could not render this page
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-300">
          An unexpected error interrupted the model snapshot. Try again to
          reload the page data.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          className="mt-5 rounded-xl border border-amber-300/50 bg-amber-300/10 px-4 py-2 text-sm font-medium text-amber-100 transition hover:border-amber-200 hover:bg-amber-300/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
        >
          Try again
        </button>
      </section>
    </main>
  );
}
