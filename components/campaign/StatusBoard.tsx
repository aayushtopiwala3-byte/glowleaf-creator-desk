// V3 §4.3-2 / V4 §5.1 Status board: Waiting · Talking · Needs you · Locked · Out. Below 1280 px the board
// scrolls sideways by column (240 px minimum, snap) with a visible fade on the right edge so the fifth
// column never looks cut off; at ≥ 1280 px all five columns fit in a grid.

import { COLUMN_HINTS, COLUMN_TITLES, type BoardColumn } from "@/lib/ui/copy";
import { CreatorCard, type CardData } from "./CreatorCard";

const ORDER: BoardColumn[] = ["waiting", "talking", "needs", "locked", "out"];
const DOT: Record<BoardColumn, string> = { waiting: "bg-lilac", talking: "bg-honey", needs: "bg-coral", locked: "bg-leaf", out: "bg-pebble" };

export function StatusBoard({ cards }: { cards: CardData[] }) {
  return (
    <div className="relative" data-testid="status-board">
      <div className="-mx-4 snap-x snap-mandatory scroll-px-4 overflow-x-auto px-4 pb-2 xl:mx-0 xl:overflow-visible xl:px-0" tabIndex={0} aria-label="Creators by status — scroll sideways for more columns">
      <div className="flex gap-3 xl:grid xl:grid-cols-5">
        {ORDER.map((col) => {
          const list = cards.filter((c) => c.status.column === col);
          return (
            <section key={col} aria-label={`${COLUMN_TITLES[col]} (${list.length})`} className="w-[80vw] min-w-[240px] max-w-[290px] shrink-0 snap-start rounded-[20px] bg-cream/70 p-2.5 ring-1 ring-line sm:w-[240px] xl:w-auto xl:min-w-0 xl:max-w-none" data-column={col}>
              <header className="mb-2 flex items-center justify-between px-1.5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <span className={`h-2 w-2 rounded-full ${DOT[col]}`} aria-hidden="true" />
                  {COLUMN_TITLES[col]}
                </h3>
                <span className="tabular rounded-full bg-paper px-2 text-xs font-semibold text-ink-soft ring-1 ring-line">{list.length}</span>
              </header>
              <div className="space-y-2">
                {list.length === 0 ? (
                  <p className="px-1.5 py-3 text-xs text-ink-soft">{COLUMN_HINTS[col]}</p>
                ) : (
                  list.map((c) => <CreatorCard key={`${c.inviteId}-${col}`} c={c} />)
                )}
              </div>
            </section>
          );
        })}
      </div>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 -right-4 w-16 bg-gradient-to-l from-cream via-cream/80 to-transparent xl:hidden" data-testid="board-fade" />
    </div>
  );
}
