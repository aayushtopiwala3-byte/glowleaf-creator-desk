// Small inline SVG icon set (no external images). All decorative unless given a title.

import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { title?: string };

function Svg({ title, children, ...p }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? "img" : undefined} {...p}>
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

export const IconSun = (p: P) => (<Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>);
export const IconGrid = (p: P) => (<Svg {...p}><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" /></Svg>);
export const IconUsers = (p: P) => (<Svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.4 3.4-5.5 6.5-5.5s5.7 2.1 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.9 2.6 2.6 3 5.2" /></Svg>);
export const IconMail = (p: P) => (<Svg {...p}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></Svg>);
export const IconPlus = (p: P) => (<Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>);
export const IconGear = (p: P) => (<Svg {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></Svg>);
export const IconClock = (p: P) => (<Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>);
export const IconChat = (p: P) => (<Svg {...p}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12Z" /></Svg>);
export const IconAlert = (p: P) => (<Svg {...p}><path d="M12 3 2.5 19.5h19L12 3Z" /><path d="M12 10v4M12 17.2v.1" /></Svg>);
export const IconLock = (p: P) => (<Svg {...p}><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></Svg>);
export const IconOut = (p: P) => (<Svg {...p}><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></Svg>);
export const IconMoon = (p: P) => (<Svg {...p}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /></Svg>);
export const IconCheck = (p: P) => (<Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>);
export const IconArrowRight = (p: P) => (<Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>);
export const IconX = (p: P) => (<Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>);
export const IconUpload = (p: P) => (<Svg {...p}><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></Svg>);
export const IconSearch = (p: P) => (<Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></Svg>);
export const IconSparkle = (p: P) => (<Svg {...p}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></Svg>);

/** Leaf illustration for empty states and the logo mark. */
export function LeafArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 80" className={className} aria-hidden="true">
      <ellipse cx="60" cy="70" rx="38" ry="5" fill="var(--line)" />
      <path d="M58 66c-18-6-26-24-20-46 20 2 34 16 32 38-3 4-7 7-12 8Z" fill="var(--leaf-soft)" stroke="var(--leaf)" strokeWidth="2" />
      <path d="M44 26c8 10 13 22 14 40" stroke="var(--leaf)" strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="82" cy="30" r="6" fill="var(--apricot-soft)" stroke="var(--apricot)" strokeWidth="2" />
      <path d="M80 22c2-3 4-3 6 0" stroke="var(--apricot)" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function EnvelopeArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 80" className={className} aria-hidden="true">
      <ellipse cx="60" cy="72" rx="36" ry="4" fill="var(--line)" />
      <rect x="28" y="20" width="64" height="44" rx="8" fill="var(--paper)" stroke="var(--leaf)" strokeWidth="2" />
      <path d="m30 24 30 22 30-22" stroke="var(--leaf)" strokeWidth="2" fill="none" />
      <circle cx="92" cy="20" r="7" fill="var(--apricot)" />
    </svg>
  );
}

export function DewdropArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 80" className={className} aria-hidden="true">
      <ellipse cx="60" cy="72" rx="30" ry="4" fill="var(--line)" />
      <path d="M60 10c12 16 20 27 20 38a20 20 0 0 1-40 0c0-11 8-22 20-38Z" fill="var(--leaf-soft)" stroke="var(--leaf)" strokeWidth="2" />
      <path d="M52 46a8 8 0 0 0 8 8" stroke="var(--paper)" strokeWidth="3" strokeLinecap="round" fill="none" />
    </svg>
  );
}
