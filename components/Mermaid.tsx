"use client";

import { useEffect, useRef, useState } from "react";

export function Mermaid({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({ startOnLoad: false, theme: "neutral", securityLevel: "strict", flowchart: { htmlLabels: true, curve: "basis" } });
        const { svg } = await mermaid.render(`m${Math.random().toString(36).slice(2)}`, code);
        if (!cancelled && ref.current) ref.current.innerHTML = svg;
      } catch (e) {
        if (!cancelled) setErr(String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);
  return (
    <div>
      <div ref={ref} className="overflow-x-auto [&_svg]:mx-auto [&_svg]:max-w-none" />
      {err && <pre className="mono whitespace-pre-wrap text-xs text-red-700">Diagram failed to render: {err}</pre>}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-stone-500">Mermaid source</summary>
        <pre className="mono mt-1 overflow-x-auto rounded bg-stone-50 p-2">{code}</pre>
      </details>
    </div>
  );
}
