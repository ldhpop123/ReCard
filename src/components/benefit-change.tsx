import { formatWon } from "@/lib/format";

// 비교 대상보다 금액이 늘었으면 ▲, 줄었으면 ▼와 차이를 보여준다. label이 있으면 "지난달 ▲3만원"처럼 앞에 붙인다.
export function BenefitChange({
  current,
  previous,
  label,
}: {
  current: number | null;
  previous: number | null;
  label?: string;
}) {
  if (current === null || previous === null || current === previous) return null;
  const up = current > previous;
  const diff = Math.abs(current - previous);
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium ${
        up ? "bg-accent-soft text-accent" : "bg-neutral-200/70 text-neutral-700"
      }`}
      title={`${label ?? "이전"} ${formatWon(previous)}`}
    >
      {label && <span className="font-normal opacity-70">{label}</span>}
      {up ? "▲" : "▼"} {formatWon(diff)}
    </span>
  );
}

// 지난 이벤트 기록이 없는 카드: 증감 대신 "신규"
export function NewBadge() {
  return <span className="inline-flex rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-medium text-white">신규</span>;
}
