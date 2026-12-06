// 카드고릴라 이벤트 문구에서 금액·기간·지급 방식을 뽑는 함수들. 브라우저 없이 돌아서 따로 시험할 수 있다.

export type PayoutMethod = "BILL" | "ACCOUNT" | "POINT";

// "28.3만원 혜택" → 283000, "5,000원" → 5000
export function parseAmount(text: string): number | null {
  const man = text.match(/([\d.,]+)\s*만\s*원/);
  if (man) return Math.round(parseFloat(man[1].replace(/,/g, "")) * 10000);
  const won = text.match(/([\d,]+)\s*원/);
  if (won) return parseInt(won[1].replace(/,/g, ""), 10);
  return null;
}

const MAN = (s: string) => Math.round(parseFloat(s.replace(/,/g, "")) * 10000);

// 1차 캐시백: "30만원 이상 이용 시 20만원 캐시백" → 200000
// "25만원 이상 이용 시, 18+3만원 캐시백" → 180000 (마케팅 동의 추가분은 빼고 앞 금액)
// "35만원 이상 할부 이용시 20만원 캐시백 받기", "25만원 이상 사용 시 23만원 청구할인"도 같은 규칙
const AFTER_CONDITION =
  /(?:이용|사용|결제)\s*시\s*,?\s*(?:최대\s*)?([\d.,]+)(?:\s*\+\s*[\d.,]+)?\s*만\s*원\s*(?:캐시백|받기|혜택|청구\s*할인|할인|상당)?/;
const BARE_CASHBACK = /([\d.,]+)\s*만\s*원\s*(?:캐시백|청구\s*할인)/;

export function primaryCashback(conditionText: string | null, rawText: string, promoText?: string | null): number | null {
  const fromCondition = conditionText?.match(AFTER_CONDITION);
  if (fromCondition) return MAN(fromCondition[1]);
  // 요약에 조건이 없으면 원문에서 "…이용 시 N만원 캐시백"이 나오는 첫 줄을 쓴다.
  for (const line of rawText.split("\n")) {
    const m = line.match(AFTER_CONDITION);
    if (m && /캐시백|받기|청구\s*할인|할인/.test(line)) return MAN(m[1]);
  }
  const bare = conditionText?.match(BARE_CASHBACK);
  if (bare) return MAN(bare[1]);
  // 사용 조건이 없는 이벤트(예: 신규회원 연회비 캐시백)는 목록 금액이 곧 1차 혜택이다. "최대 N만원"은 합계라서 쓰지 않는다.
  if (promoText && !/최대/.test(promoText)) return parseAmount(promoText);
  return null;
}

// 1차 캐시백을 받는 방식. 원문에서 가장 먼저 나오는 지급 방식 문장을 따른다(주 이벤트 설명이 앞에 온다).
// 환수 안내("결제계좌에서 자동 출금")나 카드 부가서비스("M포인트 적립")는 걸리지 않게 문장을 좁게 잡는다.
const PAYOUT_PATTERNS: [PayoutMethod, RegExp][] = [
  ["BILL", /결제\s*대금(?:에서|내역)|청구\s*대금에서\s*차감|결제일\s*할인|청구\s*할인|이용대금명세서/],
  ["ACCOUNT", /계좌로\s*(?:캐시백\s*)?(?:입금|지급)|결제\s*계좌\s*입금/],
  [
    "POINT",
    /(?:포인트|하나머니|포인트리|마일리지)\s*로\s*(?:지급|제공|적립|환급)|(?:캐시백|혜택|이벤트)[^\n%]{0,40}(?:포인트|하나머니|포인트리|마일리지)\s*(?:지급|제공|적립|환급)/,
  ],
];

// 지급 방식이 아닌 줄은 건너뛴다.
// - 다른 이벤트 이력·제외 조건("…포인트 적립 등)을 받은 경우 제외")
// - 카드 부가서비스 설명("10% 청구할인", "1.5% M포인트 적립")
const NOT_PAYOUT_LINE = /받은|받으신|이력|제외|수령|중복|%/;

export function payoutMethod(rawText: string): PayoutMethod | null {
  const lines = rawText.split("\n");
  for (const line of lines) {
    if (NOT_PAYOUT_LINE.test(line)) continue;
    let best: { method: PayoutMethod; at: number } | null = null;
    for (const [method, re] of PAYOUT_PATTERNS) {
      const at = line.search(re);
      if (at >= 0 && (!best || at < best.at)) best = { method, at };
    }
    if (best) return best.method; // 원문에서 가장 먼저 나오는 지급 방식 문장
  }
  return null;
}

// "2026.12.1 ~ 2026.12.31", "26.12.1 ~ 26.12.31", "2026. 12. 1 – 12. 31"
// → 한국 시간 기준 시작일 00:00, 종료일 23:59:59
export function parsePeriod(text: string | null): { startsAt: Date | null; endsAt: Date | null } {
  const m = text?.match(
    /(\d{2,4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*[~\-–]\s*(?:(\d{2,4})\.\s*)?(\d{1,2})\.\s*(\d{1,2})/,
  );
  if (!m) return { startsAt: null, endsAt: null };
  const pad = (s: string) => s.padStart(2, "0");
  const year = (y: string) => (y.length === 2 ? `20${y}` : y);
  const [, y1, m1, d1, y2, m2, d2] = m;
  return {
    startsAt: new Date(`${year(y1)}-${pad(m1)}-${pad(d1)}T00:00:00+09:00`),
    endsAt: new Date(`${year(y2 ?? y1)}-${pad(m2)}-${pad(d2)}T23:59:59+09:00`),
  };
}

// 요약 섹션 줄들 중 "30만원 이상 이용 시 20만원 캐시백"처럼 금액 조건이 적힌 첫 줄
export function pickCondition(lines: string[]): string | null {
  const clean = lines.map((s) => s.trim()).filter(Boolean);
  return (
    clean.find((l) => /\d[\d.,]*\s*만?\s*원/.test(l) && /(이용|결제|사용|충전)/.test(l)) ??
    clean.find((l) => /\d[\d.,]*\s*만?\s*원/.test(l)) ??
    null
  );
}

// "/card/2885/card_img/..." → "2885"
export function cardIdFromImage(url: string | null | undefined): string | null {
  return url?.match(/\/card\/(\d+)\//)?.[1] ?? null;
}

// 카드고릴라 annual_fee_basic: "국내전용 [30,000]원 / 해외겸용 [30,000]원" → 가장 싼 금액 30000, 보기 좋은 문구
export function parseAnnualFee(basic: string | null | undefined): { fee: number | null; text: string | null } {
  if (!basic) return { fee: null, text: null };
  const text = basic.replace(/\[|\]/g, "").replace(/\s+/g, " ").trim();
  const amounts = [...text.matchAll(/([\d,]+)\s*원/g)].map((m) => parseInt(m[1].replace(/,/g, ""), 10));
  const fee = amounts.length ? Math.min(...amounts) : /없음|무료/.test(text) ? 0 : null;
  return { fee, text: text || null };
}
