import { STATUS_LABEL, type CardStatus } from "@/lib/card-logic";

const STYLE: Record<CardStatus, string> = {
  // 해지 가능(돈이 걸린 행동)만 빨강, 나머지는 회색 단계
  SPENDING: "bg-neutral-900 text-white",
  CANCELABLE: "bg-accent-soft text-accent",
  WAITING: "bg-neutral-700 text-white",
  KEEPING: "bg-neutral-200/70 text-neutral-700",
  FAILED: "bg-neutral-200/70 text-neutral-600 line-through",
  CANCELLED: "bg-neutral-200/70 text-neutral-600",
};

export function StatusChip({ status }: { status: CardStatus }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}
