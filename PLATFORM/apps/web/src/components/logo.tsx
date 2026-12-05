/** Al Götür logosu: "A" monogramı + götür oku. Tek renk zemin, küçük boyutta da okunur. */
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="logo-svg">
      <defs>
        <linearGradient id="ag-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c46a3c" />
          <stop offset=".55" stopColor="#a45630" />
          <stop offset="1" stopColor="#5d2e1c" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="url(#ag-g)" />
      <path d="M14 44 26 16h4l12 28" stroke="#fbf3e8" strokeWidth="6" fill="none" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M19 34h16" stroke="#fbf3e8" strokeWidth="5" strokeLinecap="round" />
      <path d="M36 46h14M44 40l6 6-6 6" stroke="#eac18d" strokeWidth="4.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo-lockup">
      <LogoMark />
      <span className="logo-word">
        Al <span>Götür</span>
      </span>
    </span>
  );
}
