"use client";

import { catchError, type ErrorInfo } from "next/error";
import { useRouter } from "next/navigation";

type SnapshotFailureViewProps = {
  title?: string;
  onRetry: () => void;
};

function SnapshotFailureView({
  title = "Model comparison",
  onRetry,
}: SnapshotFailureViewProps) {
  return (
    <section
      role="alert"
      aria-live="assertive"
      className="rounded-2xl border border-red-400/25 bg-red-950/20 p-6 sm:p-8"
    >
      <p className="font-mono text-xs uppercase tracking-[0.22em] text-red-300/90">
        Snapshot unavailable
      </p>
      <h2 className="mt-3 text-xl font-medium tracking-tight text-zinc-100">
        {title} could not be loaded
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-300">
        The model snapshot could not be fetched or built from the upstream
        OpenRouter data. This is usually temporary. Try again to request a
        fresh snapshot, or retry if a stale cache is available.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 rounded-xl border border-amber-300/50 bg-amber-300/10 px-4 py-2 text-sm font-medium text-amber-100 transition hover:border-amber-200 hover:bg-amber-300/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
      >
        Try again
      </button>
    </section>
  );
}

export function SnapshotFetchFailure({
  title = "Model comparison",
}: {
  title?: string;
}) {
  const router = useRouter();
  return (
    <SnapshotFailureView
      title={title}
      onRetry={() => router.refresh()}
    />
  );
}

function SnapshotErrorFallback(
  { title = "Model comparison" }: { title?: string },
  { retry }: ErrorInfo,
) {
  return <SnapshotFailureView title={title} onRetry={() => retry()} />;
}

export const SnapshotErrorBoundary = catchError(SnapshotErrorFallback);
