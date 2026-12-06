// 카드 한 장의 실적·상태·순이익·재발급 가능일 계산. 기획안의 "계산 로직" 표를 따른다.

export type CardInput = {
  issuer: string;
  issuedAt: Date;
  benefitAmount: number;
  annualFee: number;
  spendTargetType: "CUMULATIVE" | "MONTHLY";
  spendTarget: number;
  spendDeadline: Date;
  retentionMonths: number;
  reissueBlockMonths: number;
  expectedPayoutAt: Date | null;
  benefitReceivedAt: Date | null;
  benefitReceivedAmount: number | null;
  cancelledAt: Date | null;
  spends: { amount: number; spentAt: Date }[];
};

export type CardStatus = "SPENDING" | "FAILED" | "WAITING" | "KEEPING" | "CANCELABLE" | "CANCELLED";

export const STATUS_LABEL: Record<CardStatus, string> = {
  SPENDING: "실적 진행 중",
  FAILED: "실적 미달",
  WAITING: "혜택 대기",
  KEEPING: "유지 중",
  CANCELABLE: "해지 가능",
  CANCELLED: "해지됨",
};

const DAY = 24 * 60 * 60 * 1000;

// 한국 시간 기준 "YYYY-MM"
function kstMonth(date: Date): string {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

export function daysUntil(date: Date, now = new Date()): number {
  return Math.ceil((date.getTime() - now.getTime()) / DAY);
}

// 실적: 누적이면 총 사용액, 월별이면 발급월~마감월의 각 달 사용액
export function spendProgress(card: CardInput, now = new Date()) {
  const total = card.spends.reduce((sum, s) => sum + s.amount, 0);

  if (card.spendTargetType === "CUMULATIVE") {
    return {
      met: total >= card.spendTarget,
      spent: total,
      target: card.spendTarget,
      remaining: Math.max(0, card.spendTarget - total),
      months: null,
    };
  }

  const byMonth = new Map<string, number>();
  for (const s of card.spends) byMonth.set(kstMonth(s.spentAt), (byMonth.get(kstMonth(s.spentAt)) ?? 0) + s.amount);
  const months: { month: string; spent: number; met: boolean }[] = [];
  const last = kstMonth(card.spendDeadline);
  for (let d = new Date(card.issuedAt); kstMonth(d) <= last; d = addMonths(d, 1)) {
    const m = kstMonth(d);
    const spent = byMonth.get(m) ?? 0;
    months.push({ month: m, spent, met: spent >= card.spendTarget });
    if (months.length > 24) break;
  }
  // 진행률은 이번 달(기간 안이면) 기준으로 보여준다.
  const current = months.find((m) => m.month === kstMonth(now)) ?? months.at(-1);
  const spent = current?.spent ?? 0;
  return {
    met: months.length > 0 && months.every((m) => m.met),
    spent,
    target: card.spendTarget,
    remaining: Math.max(0, card.spendTarget - spent),
    months,
  };
}

// 유지 기간은 혜택을 받은 날부터 센다 ("혜택 받은 달로부터 12개월 안에 탈회하면 환수").
// 아직 못 받았으면 예상 혜택 제공일, 그것도 없으면 실적 마감일을 기준으로 어림한다.
export function retentionStartsAt(card: CardInput): Date {
  return card.benefitReceivedAt ?? card.expectedPayoutAt ?? card.spendDeadline;
}

export function retentionEndsAt(card: CardInput): Date {
  return addMonths(retentionStartsAt(card), card.retentionMonths);
}

// 재발급 가능일 = 해지일(해지 전이면 유지 조건 종료일) + 재발급 제한 개월
export function reissueAvailableAt(card: CardInput): Date {
  return addMonths(card.cancelledAt ?? retentionEndsAt(card), card.reissueBlockMonths);
}

export function cardStatus(card: CardInput, now = new Date()): CardStatus {
  if (card.cancelledAt) return "CANCELLED";
  const { met } = spendProgress(card, now);
  if (!card.benefitReceivedAt) {
    if (met) return "WAITING";
    return now <= card.spendDeadline ? "SPENDING" : "FAILED";
  }
  return now < retentionEndsAt(card) ? "KEEPING" : "CANCELABLE";
}

// 순이익 = 받은 혜택 − 연회비, 예상 순이익 = 받을 혜택(실적 미달이면 0) − 연회비
export function profit(card: CardInput, now = new Date()) {
  const status = cardStatus(card, now);
  const received = card.benefitReceivedAmount ?? 0;
  const expectedBenefit = card.benefitReceivedAt ? received : status === "FAILED" ? 0 : card.benefitAmount;
  return { net: received - card.annualFee, expected: expectedBenefit - card.annualFee };
}

// 카드사별로 지금 신규 혜택을 받을 수 있는지: 그 카드사 카드가 모두 해지됐고, 가장 늦은 재발급 가능일이 지났을 때
// 해지하지 않은 카드는 유지 조건 종료일에 해지한다고 보고 가능일을 어림한다.
export type IssuerAvailability = { available: boolean; availableAt: Date; holding: boolean };

export function issuerAvailability(cards: CardInput[], now = new Date()): Map<string, IssuerAvailability> {
  const byIssuer = new Map<string, IssuerAvailability>();
  for (const card of cards) {
    const at = reissueAvailableAt(card);
    const prev = byIssuer.get(card.issuer);
    byIssuer.set(card.issuer, {
      available: false,
      availableAt: prev && prev.availableAt > at ? prev.availableAt : at,
      holding: (prev?.holding ?? false) || !card.cancelledAt,
    });
  }
  for (const v of byIssuer.values()) v.available = !v.holding && v.availableAt <= now;
  return byIssuer;
}
