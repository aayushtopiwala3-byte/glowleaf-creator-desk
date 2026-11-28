import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card mx-auto max-w-lg p-6 text-center">
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="mt-1 text-sm text-stone-600">That run or invitation doesn&apos;t exist (or was removed).</p>
      <Link className="btn btn-primary mt-4" href="/">
        Back to home
      </Link>
    </div>
  );
}
