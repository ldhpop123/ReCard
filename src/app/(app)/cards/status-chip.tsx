import { STATUS_LABEL, type CardStatus } from "@/lib/card-logic";

const STYLE: Record<CardStatus, string> = {
  SPENDING: "bg-neutral-900 text-white",
  FAILED: "bg-red-50 text-red-600",
  WAITING: "bg-amber-50 text-amber-700",
  KEEPING: "bg-neutral-100 text-neutral-700",
  CANCELABLE: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-neutral-100 text-neutral-400",
};

export function StatusChip({ status }: { status: CardStatus }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}
