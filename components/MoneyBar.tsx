// V3 §4.3-5 Money bar: committed (leaf), still open at worst case (apricot hatch), budget marker (ink).
// Pure code, no AI.

import { formatInr } from "@/lib/format";
import type { Money } from "@/lib/ui/data";

export function MoneyBar({ money, compact = false }: { money: Money; compact?: boolean }) {
  const scale = Math.max(money.worst, money.budget ?? 0, 1);
  const committedPct = (money.committed / scale) * 100;
  const openPct = (money.openAtMax / scale) * 100;
  const budgetPct = money.budget !== null ? Math.min(100, (money.budget / scale) * 100) : null;
  return (
    <div>
      <div className={`relative w-full overflow-hidden rounded-full bg-cream ring-1 ring-line ${compact ? "h-2" : "h-3.5"}`} role="img" aria-label={`${formatInr(money.committed)} locked; up to ${formatInr(money.openAtMax)} more if everyone open says yes at max${money.budget !== null ? `; budget ${formatInr(money.budget)}` : ""}`}>
        <div className="absolute inset-y-0 left-0 bg-leaf" style={{ width: `${committedPct}%` }} />
        <div
          className="absolute inset-y-0"
          style={{ left: `${committedPct}%`, width: `${openPct}%`, background: "repeating-linear-gradient(135deg, var(--apricot) 0 5px, var(--apricot-soft) 5px 10px)" }}
        />
        {budgetPct !== null && <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `calc(${budgetPct}% - 1px)` }} aria-hidden="true" />}
      </div>
      {!compact && (
        <p className="tabular mt-2 text-sm text-ink-soft">
          <b className="text-ink">{formatInr(money.committed)} locked</b>
          {money.openAtMax > 0 ? ` · up to ${formatInr(money.openAtMax)} more if everyone open says yes at max` : " · nobody is still open"}
          {money.budget !== null && ` · budget ${formatInr(money.budget)}`}
        </p>
      )}
    </div>
  );
}
