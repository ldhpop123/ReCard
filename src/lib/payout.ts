export type PayoutMethodKey = "BILL" | "ACCOUNT" | "POINT";

export const PAYOUT_LABEL: Record<PayoutMethodKey, string> = {
  BILL: "결제대금 차감",
  ACCOUNT: "계좌 환급",
  POINT: "포인트 환급",
};

export const PAYOUT_KEYS = Object.keys(PAYOUT_LABEL) as PayoutMethodKey[];

export function isPayoutKey(v: unknown): v is PayoutMethodKey {
  return typeof v === "string" && v in PAYOUT_LABEL;
}
