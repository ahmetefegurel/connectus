/** Giriş duvarına çarpan kullanıcı, girişten/kayıttan sonra kaldığı yere döner (yazdığı istek adresteki ?q= ile korunur). */
const KEY = "ag_donus";

export function saveReturn(roles: string[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname + location.search, roles }));
  } catch {
    /* gizli sekme: varsayılan sayfaya gider */
  }
}

/** Bir kez okunur. Hesap türü sayfaya uymuyorsa ya da kayıt yoksa null. */
export function takeReturn(orgType: string): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const r = raw ? (JSON.parse(raw) as { path?: unknown; roles?: unknown }) : null;
    if (!r || typeof r.path !== "string" || !/^\/(?![/\\])/.test(r.path)) return null;
    return Array.isArray(r.roles) && r.roles.includes(orgType) ? r.path : null;
  } catch {
    return null;
  }
}
