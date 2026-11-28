export interface IssueView {
  code: string;
  level: string;
  sheet: string | null;
  row: number | null;
  field: string | null;
  value: string | null;
  message: string;
  fix: string;
}

/** Problems grouped by sheet, with Excel row numbers and plain-English fixes. */
export function IssueList({ issues }: { issues: IssueView[] }) {
  const groups = new Map<string, IssueView[]>();
  for (const i of issues) {
    const k = i.sheet === "File" || !i.sheet ? "File" : `${i.sheet} sheet`;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  return (
    <div className="space-y-3">
      {[...groups.entries()].map(([sheet, list]) => (
        <div key={sheet}>
          <div className="label mb-1">{sheet}</div>
          <ul className="space-y-1.5">
            {list.map((i, n) => (
              <li key={n} className="rounded-md border border-stone-200 bg-white px-2.5 py-2 text-sm">
                <div className="flex flex-wrap items-baseline gap-2">
                  <code className={`mono rounded px-1 text-[11px] font-semibold ${i.level === "ERROR" ? "bg-red-100 text-red-800" : i.level === "INFO" ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}`}>{i.code}</code>
                  {i.row && <span className="text-xs font-semibold text-stone-600">Row {i.row}</span>}
                  {i.field && <span className="text-xs text-stone-500">{i.field}</span>}
                  <span className="text-stone-900">{i.message}</span>
                </div>
                <div className="mt-0.5 text-xs text-stone-600">Fix: {i.fix}</div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
