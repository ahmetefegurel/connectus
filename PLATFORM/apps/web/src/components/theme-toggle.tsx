"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark";
export const THEME_KEY = "ag_theme";

/**
 * İlk boyamadan önce çalışır (layout <head>), böylece gece modunda sayfa bir an açık renkte yanıp sönmez.
 * Varsayılan gündüz: gece modu yalnızca kullanıcı düğmeye bastıysa açılır (sistem teması demo sırasında sürpriz yapmasın).
 */
export const themeBootScript = `(function(){try{document.documentElement.dataset.theme=localStorage.getItem("${THEME_KEY}")==="dark"?"dark":"light";}catch(e){}})();`;

/** Üst menüde gece / gündüz düğmesi. Seçim tarayıcıda saklanır. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
    };
    // Tüm ekran bir anda parlamasın: eski ve yeni tema kısa süre birbirine karışır
    if (document.startViewTransition) document.startViewTransition(apply);
    else apply();
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // gizli sekme vb.: yalnızca bu oturum için geçerli olur
    }
    setTheme(next);
  };

  if (!theme) return null;
  const dark = theme === "dark";
  return (
    <button type="button" className="theme-toggle" onClick={toggle} aria-label={dark ? "Gündüz moduna geç" : "Gece moduna geç"} title={dark ? "Gündüz modu" : "Gece modu"}>
      {dark ? (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
        </svg>
      ) : (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
          <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
        </svg>
      )}
    </button>
  );
}
