import { randomUUID } from "node:crypto";
import { ledgerEntries } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";

/**
 * Çift taraflı defter (ledger). PSP raporlarıyla günlük mutabakatın temeli.
 * Para platform hesabına HİÇ girmez (6493): PSP_ESCROW, PSP'deki alt üye işyeri blokesini temsil eder.
 *
 *  Ödeme:   Dr PSP_ESCROW            / Cr ORDER_LIABILITY (sipariş başı), INSTALLMENT_FEE_PASSTHROUGH
 *  Hakediş: Dr ORDER_LIABILITY       / Cr SELLER_PAYABLE, PLATFORM_FEE_REVENUE, PLATFORM_FEE_VAT_PAYABLE,
 *                                         PAYMENT_FEE, STOPAJ_PAYABLE
 *  İade:    Dr ORDER_LIABILITY       / Cr BUYER_REFUND
 */
export type LedgerAccount =
  | "PSP_ESCROW"
  | "ORDER_LIABILITY"
  | "INSTALLMENT_FEE_PASSTHROUGH"
  | "SELLER_PAYABLE"
  | "PLATFORM_FEE_REVENUE"
  | "PLATFORM_FEE_VAT_PAYABLE"
  | "PAYMENT_FEE"
  | "STOPAJ_PAYABLE"
  | "BUYER_REFUND";

export interface LedgerLine {
  account: LedgerAccount;
  debit?: number;
  credit?: number;
  orgId?: string | null;
  orderId?: string | null;
}

export class UnbalancedLedgerError extends Error {}

export async function postLedger(db: DbOrTx, memo: string, lines: LedgerLine[]): Promise<string> {
  const nonZero = lines.filter((l) => (l.debit ?? 0) !== 0 || (l.credit ?? 0) !== 0);
  const dr = nonZero.reduce((s, l) => s + (l.debit ?? 0), 0);
  const cr = nonZero.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (dr !== cr) throw new UnbalancedLedgerError(`Defter dengesiz: borç ${dr} ≠ alacak ${cr} (${memo})`);
  const txId = randomUUID();
  if (nonZero.length === 0) return txId;
  await db.insert(ledgerEntries).values(
    nonZero.map((l) => ({
      txId,
      account: l.account,
      orgId: l.orgId ?? null,
      orderId: l.orderId ?? null,
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
      memo,
    })),
  );
  return txId;
}
