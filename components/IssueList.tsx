// Upload problems as a friendly checklist (V4 §2: no codes, no raw field names), and the tidy-ups
// collapsed into one line with an expandable plain list.

import { plainProblem, tidyUps, type IssueLike } from "@/lib/copy";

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

/** Problems grouped by sheet, with Excel row numbers and the fix. */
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
            {list.map((i, n) => {
              const p = plainProblem(i);
              const err = i.level === "ERROR";
              return (
                <li key={n} className="flex gap-3 rounded-xl border border-line bg-paper px-3 py-2.5 text-sm" data-testid="issue">
                  <span aria-hidden="true" className={`mt-0.5 ${err ? "text-coral" : "text-ink-soft"}`}>
                    {err ? "☐" : "✓"}
                  </span>
                  <span className="min-w-0">
                    <span className="text-ink">
                      {i.row ? <b>Row {i.row}: </b> : null}
                      {p.message}
                    </span>
                    {err && <span className="mt-0.5 block text-xs text-ink-soft">How to fix: {p.fix}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** "We tidied 22 small things in your file — nothing for you to fix." + an expandable plain list. */
export function TidyUpList({ warnings }: { warnings: IssueLike[] }) {
  const t = tidyUps(warnings);
  if (!t.count && !t.notes.length) return null;
  return (
    <div className="space-y-2" data-testid="tidy-ups">
      {t.notes.length > 0 && (
        <ul className="space-y-1 text-sm text-ink">
          {t.notes.map((n, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden="true" className="text-honey">•</span>
              {n}
            </li>
          ))}
        </ul>
      )}
      {t.count > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-ink">{t.headline}</summary>
          <ul className="mt-2 space-y-1 text-sm text-ink-soft">
            {t.lines.map((l, i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden="true" className="text-leaf">✓</span>
                {l}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
