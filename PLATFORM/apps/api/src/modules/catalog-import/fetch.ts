import { lookup } from "node:dns/promises";
import net from "node:net";
import { config } from "../../config";
import { badRequest } from "../../lib/core";

const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
/** Standart bot biçimi (Mozilla uyumlu + kimliğimiz): kendimizi gizlemiyoruz, ama "Mozilla" içermeyen istekleri reddeden güvenlik duvarlarına takılmıyoruz */
const UA = "Mozilla/5.0 (compatible; AlGoturKatalogAktarici/1.0; +https://github.com/ahmetefegurel/connectus)";

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

async function assertPublic(u: URL) {
  if (!["http:", "https:"].includes(u.protocol)) throw badRequest("BAD_URL", "Yalnızca http/https adresleri desteklenir");
  if (config.importAllowPrivate) return;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw badRequest("BAD_URL", "Adres çözümlenemedi");
  if (addrs.some((a) => isPrivateIp(a.address))) throw badRequest("BAD_URL", "Bu adrese erişilemez");
}

export interface Fetched {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

/** SSRF korumalı, boyut ve süre sınırlı GET. Yönlendirmeleri elle izler, her adımda adresi yeniden denetler. */
export async function safeFetch(rawUrl: string, accept = "text/html,application/json;q=0.9,*/*;q=0.5"): Promise<Fetched> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim().match(/^https?:\/\//i) ? rawUrl.trim() : `https://${rawUrl.trim()}`);
  } catch {
    throw badRequest("BAD_URL", "Geçerli bir web adresi girin");
  }
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": UA, accept, "accept-language": "tr-TR,tr;q=0.9" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((e: Error) => {
      throw badRequest("FETCH_FAILED", `Siteye ulaşılamadı: ${e.name === "TimeoutError" ? "zaman aşımı" : e.message}`);
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    const body = new TextDecoder("utf-8").decode(Buffer.concat(chunks));
    return { url: url.toString(), status: res.status, contentType: res.headers.get("content-type") ?? "", body };
  }
  throw badRequest("FETCH_FAILED", "Çok fazla yönlendirme");
}

/** Hata fırlatmadan JSON dener (Shopify/Woo uçları için) */
export async function tryJson(url: string): Promise<unknown | null> {
  try {
    const r = await safeFetch(url, "application/json");
    if (r.status !== 200 || !/json/.test(r.contentType)) return null;
    return JSON.parse(r.body);
  } catch {
    return null;
  }
}
