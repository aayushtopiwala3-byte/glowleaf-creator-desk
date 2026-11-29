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

/** Problems as a friendly checklist, grouped by sheet, with Excel row numbers and the fix. */
export function IssueList({ issues }: { issues: IssueView[] }) {
  const groups = new Map<string, IssueView[]>();
  for (const i of issues) {
    const k = i.sheet === "File" || !i.sheet ? "The file" : `${i.sheet} sheet`;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  return (
    <div className="space-y-3">
      {[...groups.entries()].map(([sheet, list]) => (
        <div key={sheet}>
          <div className="label mb-1.5">{sheet}</div>
          <ul className="space-y-1.5">
            {list.map((i, n) => (
              <li key={n} className="flex gap-3 rounded-xl border border-line bg-paper px-3 py-2.5 text-sm">
                <span aria-hidden="true" className={`mt-0.5 ${i.level === "ERROR" ? "text-coral" : "text-ink-soft"}`}>
                  {i.level === "ERROR" ? "☐" : "✓"}
                </span>
                <span className="min-w-0">
                  <span className="text-ink">
                    {i.row ? <b>Row {i.row}: </b> : null}
                    {i.message}
                  </span>
                  <span className="mt-0.5 block text-xs text-ink-soft">
                    {i.level === "ERROR" ? "How to fix: " : ""}
                    {i.fix} <code className="mono ml-1 rounded bg-cream px-1 text-[10px] text-ink-soft">{i.code}</code>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
