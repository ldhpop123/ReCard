import { formatWon } from "@/lib/format";

// 직전 수집 대비 혜택 금액이 늘었으면 ▲, 줄었으면 ▼와 차이를 보여준다.
export function BenefitChange({
  current,
  previous,
}: {
  current: number | null;
  previous: number | null;
}) {
  if (current === null || previous === null || current === previous) return null;
  const up = current > previous;
  const diff = Math.abs(current - previous);
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium ${
        up ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-600"
      }`}
      title={`이전 ${formatWon(previous)}`}
    >
      {up ? "▲" : "▼"} {formatWon(diff)}
    </span>
  );
}
