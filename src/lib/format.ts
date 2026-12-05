// 283000 → "28.3만원", 5000 → "5,000원"
export function formatWon(amount: number): string {
  if (amount >= 10000) {
    const man = amount / 10000;
    return `${Number.isInteger(man) ? man : man.toFixed(1).replace(/\.0$/, "")}만원`;
  }
  return `${amount.toLocaleString("ko-KR")}원`;
}

// 한국 시간 기준 "12.31" 형식
export function formatMonthDay(date: Date): string {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${m}.${d}`;
}
