import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Db } from "../db/client";
import { auditLog } from "../db/schema";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, "NOT_FOUND", `${what} bulunamadı`);
export const forbidden = (msg = "Bu işlem için yetkiniz yok") => new AppError(403, "FORBIDDEN", msg);
export const badRequest = (code: string, msg: string) => new AppError(400, code, msg);
export const conflict = (code: string, msg: string) => new AppError(409, code, msg);

// ── Şifre (scrypt) ──
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [algo, saltB64, keyB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scrypt(pw, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(key, expected);
}

// ── Kimlikler ──
export function newOrderNo(now: Date): string {
  const ymd = now.toISOString().slice(2, 10).replace(/-/g, "");
  return `TH${ymd}${randomInt(100000, 999999)}`;
}

export function newDeliveryPin(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

// ── IBAN (TR, mod 97) ──
export function isValidTrIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^TR\d{24}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of numeric) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

export const ETTN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── Denetim kaydı ──
export async function audit(
  db: DbOrTx,
  actorUserId: string | null,
  action: string,
  entity: string,
  entityId: string,
  data: Record<string, unknown> = {},
) {
  await db.insert(auditLog).values({ actorUserId, action, entity, entityId, data });
}

export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };
