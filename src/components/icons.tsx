/**
 * Every icon on the site, inline so they take their colour from CSS.
 * The social marks are the platforms' own glyphs.
 */

type P = { className?: string };
const base = { 'aria-hidden': true, focusable: false } as const;

/* ------------------------------------------------------------- interface */

export const CopyIcon = ({ className }: P) => (
  <svg {...base} className={className} width="16" height="16" viewBox="0 0 16 16" fill="none">
    <path
      d="M7.5 5.5H12C13.1046 5.5 14 6.39543 14 7.5V12C14 13.1046 13.1046 14 12 14H7.5C6.39543 14 5.5 13.1046 5.5 12V7.5C5.5 6.39543 6.39543 5.5 7.5 5.5Z"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path
      d="M10.5 3.2V3C10.5 2.60218 10.342 2.22064 10.0607 1.93934C9.77936 1.65804 9.39782 1.5 9 1.5H3.5C3.10218 1.5 2.72064 1.65804 2.43934 1.93934C2.15804 2.22064 2 2.60218 2 3V8.5C2 8.89782 2.15804 9.27936 2.43934 9.56066C2.72064 9.84196 3.10218 10 3.5 10H3.8"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

/** An arrow up and out: this link leaves the site. */
export const ArrowIcon = ({ className }: P) => (
  <svg {...base} className={className} width="14" height="14" viewBox="0 0 14 14" fill="none">
    <path d="M4 10L10 4M10 9V4H5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const InfoIcon = ({ className }: P) => (
  <svg {...base} className={className} width="16" height="16" viewBox="0 0 16 16" fill="none">
    <circle cx="8" cy="8" r="7.14" stroke="currentColor" strokeWidth="1.71" />
    <path d="M8 7.08571V11.2" stroke="currentColor" strokeWidth="1.83" strokeLinecap="round" />
    <circle cx="8" cy="4.8" r="1.09" fill="currentColor" />
  </svg>
);

export const TrophyIcon = ({ className }: P) => (
  <svg {...base} className={className} width="15" height="15" viewBox="0 0 15 15" fill="currentColor">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M3.75 0H11.25V1.875H15V3.75C15 6.05289 13.3393 7.96789 11.1503 8.36285C10.8316 9.71597 9.78 10.7863 8.4375 11.1318V13.125H11.25V15H3.75V13.125H6.5625V11.1318C5.21997 10.7863 4.16839 9.71597 3.84975 8.36285C1.66065 7.96789 0 6.05289 0 3.75V1.875H3.75V0ZM11.25 6.40246V3.75H13.125C13.125 4.97458 12.3423 6.01637 11.25 6.40246ZM3.75 3.75H1.875C1.875 4.97458 2.65764 6.01637 3.75 6.40246V3.75Z"
    />
  </svg>
);

/** A coin, face on: a disc with a ring struck inside the rim. */
export const CoinIcon = ({ className }: P) => (
  <svg {...base} className={className} width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
    <path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0Zm0 2.6a5.4 5.4 0 1 0 0 10.8A5.4 5.4 0 0 0 8 2.6Zm0 2.2a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4Z" fillRule="evenodd" clipRule="evenodd" />
  </svg>
);

export const StarIcon = ({ className }: P) => (
  <svg {...base} className={className} width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
    <path d="M8 .7l2.2 4.6 5 .7-3.6 3.5.9 5L8 12.1l-4.5 2.4.9-5L.8 6l5-.7L8 .7Z" />
  </svg>
);

/* ---------------------------------------------------------------- socials */

export const KickIcon = ({ className }: P) => (
  <svg {...base} className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M1.333 0h8v5.333H12V2.667h2.667V0h8v8H20v2.667h-2.667v2.666H20V16h2.667v8h-8v-2.667H12v-2.666H9.333V24h-8Z" />
  </svg>
);

export const DiscordIcon = ({ className }: P) => (
  <svg {...base} className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18 18 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.8 19.8 0 0 0 6 3l1.3-2a12.7 12.7 0 0 1-2-1l.5-.4a14 14 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.7 19.7 0 0 0 6-3c.5-5.1-.8-9.6-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />
  </svg>
);

export const YouTubeIcon = ({ className }: P) => (
  <svg {...base} className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.2 3.6-6.2 3.6Z" />
  </svg>
);

export const XIcon = ({ className }: P) => (
  <svg {...base} className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M18.2 2.3h3.4l-7.4 8.4 8.7 11.5h-6.8l-5.3-7-6.1 7H1.3l7.9-9L.9 2.3h7l4.8 6.4 5.5-6.4Zm-1.2 17.9h1.9L7 4.2H5Z" />
  </svg>
);
