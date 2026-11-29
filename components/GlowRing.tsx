// V3 §4.3-1 Glow ring: fills leaf green as creators are accounted for; a soft apricot glow pulses while
// the campaign is live. Pure SVG, server-rendered with the real numbers (no zeros waiting for JS).

export function GlowRing({ done, total, live, size = 120, label = "accounted for" }: { done: number; total: number; live: boolean; size?: number; label?: string }) {
  const stroke = Math.max(6, Math.round(size / 14));
  const r = (size - stroke) / 2 - 4;
  const c = 2 * Math.PI * r;
  const pct = total ? done / total : 0;
  const complete = total > 0 && done >= total;
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }} role="img" aria-label={`${done} of ${total} creators ${label}`} data-testid="glow-ring" data-done={done} data-total={total}>
      {live && !complete && <span className="glow-pulse absolute inset-1 rounded-full" style={{ boxShadow: "0 0 0 6px var(--apricot-soft), 0 0 28px 6px rgb(242 162 122 / .45)" }} aria-hidden="true" />}
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="relative -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="var(--paper)" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--leaf)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset .24s ease-out" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="tabular font-display font-semibold leading-none text-ink" style={{ fontSize: Math.round(size / 4.2) }}>
            {done}
            <span className="text-ink-soft"> / {total}</span>
          </div>
          {size >= 96 && <div className="mt-1 text-[11px] text-ink-soft">{label}</div>}
        </div>
      </div>
    </div>
  );
}
