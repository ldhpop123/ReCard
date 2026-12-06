// 카드 등록 화면의 카드사 목록. 이벤트(카드고릴라)의 카드사 이름과 같게 맞춰야 "받을 수 있는 이벤트" 필터가 동작한다.
export const ISSUERS = [
  "삼성카드",
  "신한카드",
  "KB국민카드",
  "현대카드",
  "롯데카드",
  "하나카드",
  "NH농협카드",
  "IBK기업은행",
] as const;

// 다루지 않는 카드사 (우리카드, BC카드). 수집·목록에서 뺀다.
export function isExcludedIssuer(name: string): boolean {
  return /우리|BC|바로카드/i.test(name);
}

// "30만원 이상 이용 시 20만원 캐시백" → 300000 (실적 조건 금액)
export function parseSpendTarget(condition: string | null): number | null {
  const m = condition?.match(/([\d.,]+)\s*만\s*원\s*이상/) ?? condition?.match(/([\d.,]+)\s*만\s*원\s*(?:이용|결제)/);
  return m ? Math.round(parseFloat(m[1].replace(/,/g, "")) * 10000) : null;
}

// Date → <input type="date"> 값 (한국 시간)
export function toDateInput(date: Date): string {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// <input type="date"> 값 → 한국 시간 그날 00:00 (end면 23:59:59)
export function fromDateInput(value: string, end = false): Date {
  return new Date(`${value}T${end ? "23:59:59" : "00:00:00"}+09:00`);
}

// "최근 6개월 이용·탈회 이력 없음" → 6, "탈회 후 1년 초과" → 12. 기간을 못 찾으면 null
export function parseMonths(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = text.match(/(\d+)\s*개월/);
  if (m) return Number(m[1]);
  const y = text.match(/(\d+)\s*년/);
  return y ? Number(y[1]) * 12 : null;
}
