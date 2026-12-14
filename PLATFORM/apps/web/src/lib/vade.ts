/** Vadeli alım planlarının ortak tipleri ve metinleri (alıcı ve operasyon ekranları) */
export type Status = "ACTIVE" | "OVERDUE" | "COLLECTION" | "PAID" | "CLOSED";
export interface Payoff {
  principal: number;
  fee: number;
  feeFull: number;
  saved: number;
  lateFee: number;
  daysLate: number;
  total: number;
}
export interface VadePlan {
  id: string;
  status: Status;
  statusLabel: string;
  termDays: number;
  financed: number;
  principal: number;
  fee: number;
  startAt: string | null;
  dueDate: string | null;
  daysToDue: number | null;
  payoff: Payoff | null;
  paidAt: string | null;
  paidAmount: number;
  feePaid: number;
  lateFeePaid: number;
  onTime: boolean | null;
  reminders: { kind: string; at: string; text: string }[];
  repaymentIban: string | null;
  orders: { id: string; orderNo: string; sellerName: string; gross: number; status: string; financed: number; reduced: number }[];
}
export interface BuyerVade {
  summary: {
    open: number;
    outstanding: number;
    payoffToday: number;
    overdue: number;
    next: { id: string; dueDate: string; daysToDue: number; amount: number } | null;
    paidOnTime: number;
    paidLate: number;
  };
  plans: VadePlan[];
  policy: { minFeeDays: number; lateDailyRate: number; collectionAfterDays: number };
  canSimulate: boolean;
}
export interface Repayment {
  iban: string;
  amount: number;
  breakdown: Payoff;
  validOn: string;
}

export const PLAN_TONE: Record<Status, string> = {
  ACTIVE: "badge-info",
  OVERDUE: "badge-danger",
  COLLECTION: "badge-danger",
  PAID: "badge-ok",
  CLOSED: "",
};

export function dueText(p: Pick<VadePlan, "status" | "daysToDue" | "payoff">) {
  if (p.daysToDue == null) return "";
  if (p.status === "ACTIVE") return p.daysToDue === 0 ? "Bugün son gün" : `${p.daysToDue} gün kaldı`;
  if (p.status === "OVERDUE" || p.status === "COLLECTION") return `${p.payoff?.daysLate ?? -p.daysToDue} gün gecikti`;
  return "";
}

