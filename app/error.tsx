"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card mx-auto max-w-lg p-6 text-center">
      <h1 className="text-lg font-semibold text-red-800">Something went wrong on this page</h1>
      <p className="mt-1 text-sm text-stone-600">The error was logged{error.digest ? ` (id ${error.digest})` : ""}. Nothing was sent to creators by viewing this page.</p>
      <button className="btn btn-primary mt-4" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
