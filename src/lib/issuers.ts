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
// "탈회 후 N개월/년", "직전·최근 N개월"을 먼저 본다 ("유효기간 만료 4개월 도래·탈회 후 7개월 경과" → 7)
export function parseMonths(text: string | null | undefined): number | null {
  if (!text) return null;
  const toMonths = (n: string, unit: string) => (unit === "년" ? Number(n) * 12 : Number(n));
  const after = text.match(/(?:탈회|해지)\s*후\s*(\d+)\s*(개월|년)/);
  if (after) return toMonths(after[1], after[2]);
  const recent = text.match(/(?:직전|최근)\s*(\d+)\s*(개월|년)/);
  if (recent) return toMonths(recent[1], recent[2]);
  const any = text.match(/(\d+)\s*(개월|년)(?!\s*\d)/);
  return any ? toMonths(any[1], any[2]) : null;
}

// 혜택 제공일 문구 → 날짜 (YYYY-MM-DD). 못 읽으면 null
// "2027-02-17 이후", "2027.2.17(수)", "2027년 2월 17일", "2027년 2월 말경" → 말일, "2027년 2월 중순경" → 15일,
// "27.2.28 이내" → 2027-02-28
export function parsePayoutDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const full = text.match(/(\d{4}|\d{2})\s*[.\-년]\s*(\d{1,2})\s*[.\-월]\s*(\d{1,2})\s*일?/);
  if (full) return `${year(full[1])}-${pad(Number(full[2]))}-${pad(Number(full[3]))}`;
  const month = text.match(/(\d{4})\s*[.\-년]\s*(\d{1,2})\s*월?\s*(초|중순|말)?/);
  if (month) {
    const y = Number(month[1]);
    const m = Number(month[2]);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const day = month[3] === "초" ? 5 : month[3] === "중순" ? 15 : lastDay;
    return `${y}-${pad(m)}-${pad(day)}`;
  }
  return null;
}

// ---------- 카드사별 신규 기준 ----------
// 2026년 12월 수집한 카드고릴라 이벤트 원문 기준. 카드사가 기준을 바꾸면 여기만 고친다.
// - USAGE: "직전 N개월 결제(이용) 이력 없음". 카드를 유지한 채 N개월 안 쓰면 다시 신규.
//          cancelCounts면 탈회 이력도 따진다(탈회하면 그날부터 다시 N개월).
// - CANCEL: "보유 이력 없음" 또는 "탈회 후 N개월". 탈회해야 하고, 정지는 보유로 친다.
export type ReissueBasis = "USAGE" | "CANCEL";
export type ReissueRule = { basis: ReissueBasis; cancelCounts: boolean; rule: string };

export const REISSUE_RULES: Record<string, ReissueRule> = {
  삼성카드: { basis: "USAGE", cancelCounts: true, rule: "직전 6개월 결제·탈회 이력 없음 (정기결제·후불하이패스 포함)" },
  신한카드: { basis: "USAGE", cancelCounts: true, rule: "직전 6개월 이용·탈회 이력 없음" },
  KB국민카드: { basis: "USAGE", cancelCounts: false, rule: "직전 6개월 결제 이력 없음 (KB BC 포함)" },
  롯데카드: { basis: "USAGE", cancelCounts: true, rule: "직전 6개월 결제 이력 없음, 탈회 이력 없음" },
  하나카드: { basis: "USAGE", cancelCounts: false, rule: "직전 6개월 결제 등 이력 없음 (해외결제·카드대출 포함)" },
  IBK기업은행: { basis: "CANCEL", cancelCounts: true, rule: "직전 6개월 IBK 신용카드 보유 이력 없음" },
  NH농협카드: { basis: "CANCEL", cancelCounts: true, rule: "최초 발급 또는 탈회 후 7개월 경과" },
  현대카드: { basis: "CANCEL", cancelCounts: true, rule: "최초 발급 또는 탈회 후 1년 초과" },
};

// 모르는 카드사는 보수적으로 탈회 기준으로 본다.
export function reissueRuleFor(issuer: string): ReissueRule {
  return REISSUE_RULES[issuer] ?? { basis: "CANCEL", cancelCounts: true, rule: "카드사 기준 확인 필요" };
}
