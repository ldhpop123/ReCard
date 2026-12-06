import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatWon } from "@/lib/format";
import { toDateInput } from "@/lib/issuers";
import {
  cardStatus,
  daysUntil,
  profit,
  reissueAvailableAt,
  retentionEndsAt,
  spendProgress,
} from "@/lib/card-logic";
import {
  addChecklistItem,
  addSpend,
  cancelCard,
  deleteCard,
  deleteSpend,
  markBenefitReceived,
  removeChecklistItem,
  toggleChecklistItem,
  undoCardState,
} from "../actions";
import { parseChecklist } from "@/lib/checklist";
import { StatusChip } from "../status-chip";
import { ConfirmButton } from "../confirm-button";

const input = "rounded-lg border border-neutral-200 bg-white px-3 py-2 text-base outline-none focus:border-neutral-900";

export default function CardDetailPage({ params }: PageProps<"/cards/[id]">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-500">불러오는 중…</p>}>
        <CardDetail params={params} />
      </Suspense>
    </main>
  );
}

function fmtDate(d: Date) {
  return d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
}

async function CardDetail({ params }: { params: PageProps<"/cards/[id]">["params"] }) {
  const session = await requireSession();
  const { id } = await params;
  const card = await prisma.card.findFirst({
    where: { id, userId: session.user.id },
    include: { spends: { orderBy: { spentAt: "desc" } }, event: { select: { id: true, imagePath: true } } },
  });
  if (!card) notFound();

  const now = new Date();
  const status = cardStatus(card, now);
  const progress = spendProgress(card, now);
  const p = profit(card, now);
  const retentionEnd = retentionEndsAt(card);
  const reissueAt = reissueAvailableAt(card);
  const ratio = progress.target > 0 ? Math.min(1, progress.spent / progress.target) : 1;
  const today = toDateInput(now);

  const timeline = [
    { label: "발급", date: card.issuedAt },
    { label: "실적 마감", date: card.spendDeadline },
    ...(card.benefitReceivedAt
      ? [{ label: "혜택 받음", date: card.benefitReceivedAt }]
      : card.expectedPayoutAt
        ? [{ label: "혜택 예정", date: card.expectedPayoutAt }]
        : []),
    { label: "유지 조건 끝", date: retentionEnd },
    ...(card.cancelledAt ? [{ label: "해지", date: card.cancelledAt }] : []),
    { label: "재발급 가능", date: reissueAt },
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  return (
    <article>
      <nav className="flex items-center justify-between pt-6 pb-4 text-sm">
        <Link href="/cards" className="text-neutral-600">
          ← 내 카드
        </Link>
        <Link href={`/cards/${card.id}/edit`} className="text-neutral-600">
          수정
        </Link>
      </nav>

      <div className="flex items-center gap-4">
        {card.event?.imagePath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/card-images/${card.event.imagePath}`} alt="" className="h-20 w-20 object-contain" />
        )}
        <div className="min-w-0">
          <p className="text-sm text-neutral-600">{card.issuer}</p>
          <h1 className="text-xl font-semibold">{card.name}</h1>
          <div className="mt-1.5">
            <StatusChip status={status} />
          </div>
        </div>
      </div>

      <section className="mt-6 grid grid-cols-3 divide-x divide-neutral-200/70 rounded-2xl border border-neutral-200 py-4 text-center">
        <Stat label="혜택" value={formatWon(card.benefitReceivedAmount ?? card.benefitAmount)} />
        <Stat label="연회비" value={formatWon(card.annualFee)} />
        <Stat
          label={card.benefitReceivedAt ? "순이익" : "예상 순이익"}
          value={`${(card.benefitReceivedAt ? p.net : p.expected) < 0 ? "−" : ""}${formatWon(Math.abs(card.benefitReceivedAt ? p.net : p.expected))}`}
        />
      </section>

      {/* 실적 */}
      <section className="mt-8">
        <div className="flex items-baseline justify-between">
          <h2 className="font-medium">실적</h2>
          <span className="text-sm text-neutral-600">
            {card.spendTargetType === "MONTHLY" ? "매달 " : ""}
            {formatWon(card.spendTarget)} · ~{fmtDate(card.spendDeadline)}
          </span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-100">
          <div
            className={`h-full rounded-full ${progress.met ? "bg-neutral-500" : "bg-neutral-900"}`}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
        <p className="mt-2 flex justify-between text-sm text-neutral-600">
          <span>
            {formatWon(progress.spent)} 사용{card.spendTargetType === "MONTHLY" && " (이번 달)"}
          </span>
          <span>
            {progress.met ? "달성" : `${formatWon(progress.remaining)} 남음 · D-${Math.max(0, daysUntil(card.spendDeadline, now))}`}
          </span>
        </p>
        {progress.months && (
          <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {progress.months.map((m) => (
              <li key={m.month} className={`rounded-full px-2 py-0.5 ${m.met ? "bg-neutral-900 text-white" : "bg-white text-neutral-600"}`}>
                {m.month.slice(5)}월 {formatWon(m.spent)}
              </li>
            ))}
          </ul>
        )}

        {!card.cancelledAt && (
          <form action={addSpend.bind(null, card.id)} className="mt-4 flex gap-2">
            <input type="number" inputMode="numeric" name="amount" placeholder="사용 금액 (원)" required min={1} className={`${input} min-w-0 flex-1`} />
            <input type="date" name="spentAt" defaultValue={today} required className={`${input} w-36`} />
            <button className="shrink-0 rounded-lg bg-accent px-4 text-sm font-medium text-white">추가</button>
          </form>
        )}

        {card.spends.length > 0 && (
          <ul className="mt-3 divide-y divide-neutral-200/70 card px-4 text-sm">
            {card.spends.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2">
                <span className="text-neutral-600">{fmtDate(s.spentAt)}</span>
                <span className="flex items-center gap-3">
                  {formatWon(s.amount)}
                  <form action={deleteSpend.bind(null, card.id, s.id)}>
                    <button className="text-neutral-300 hover:text-neutral-600" aria-label="삭제">
                      ✕
                    </button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 수령 유의사항 체크리스트 */}
      <Checklist cardId={card.id} value={card.checklist} />

      {/* 타임라인 */}
      <section className="mt-8">
        <h2 className="font-medium">날짜</h2>
        <ol className="mt-3 space-y-2 border-l border-neutral-200 pl-4 text-sm">
          {timeline.map((t) => (
            <li key={t.label} className={`relative ${t.date <= now ? "text-neutral-500" : ""}`}>
              <span className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ${t.date <= now ? "bg-neutral-300" : "bg-neutral-900"}`} />
              <span className="inline-block w-24">{t.label}</span>
              {fmtDate(t.date)}
              {t.date > now && <span className="ml-2 text-neutral-500">D-{daysUntil(t.date, now)}</span>}
            </li>
          ))}
        </ol>
      </section>

      {/* 혜택·해지 */}
      <section className="mt-8 space-y-3">
        {card.benefitReceivedAt ? (
          <Done label={`혜택 ${formatWon(card.benefitReceivedAmount ?? 0)} 받음 (${fmtDate(card.benefitReceivedAt)})`} undo={undoCardState.bind(null, card.id, "benefit")} />
        ) : (
          <form action={markBenefitReceived.bind(null, card.id)} className="flex gap-2">
            <input type="number" inputMode="numeric" name="amount" defaultValue={card.benefitAmount} required min={0} className={`${input} min-w-0 flex-1`} />
            <input type="date" name="receivedAt" defaultValue={today} required className={`${input} w-36`} />
            <button className="shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium">혜택 받음</button>
          </form>
        )}
        {card.cancelledAt ? (
          <Done label={`해지함 (${fmtDate(card.cancelledAt)})`} undo={undoCardState.bind(null, card.id, "cancel")} />
        ) : (
          <form action={cancelCard.bind(null, card.id)} className="flex gap-2">
            <input type="date" name="cancelledAt" defaultValue={today} required className={`${input} min-w-0 flex-1`} />
            <ConfirmButton
              message={now < retentionEnd ? `유지 조건(${fmtDate(retentionEnd)}) 전입니다. 해지하면 혜택이 환수될 수 있어요. 해지로 표시할까요?` : "해지로 표시할까요?"}
              className="shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-sm"
            >
              해지
            </ConfirmButton>
          </form>
        )}
      </section>

      {card.memo && (
        <section className="mt-8">
          <h2 className="font-medium">메모</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-700">{card.memo}</p>
        </section>
      )}

      {card.event && (
        <Link href={`/events/${card.event.id}`} className="mt-8 block text-sm text-neutral-600 underline">
          이벤트 원문 보기
        </Link>
      )}

      <form action={deleteCard.bind(null, card.id)} className="mt-10">
        <ConfirmButton message="이 카드를 삭제할까요? 사용액 기록도 함께 지워집니다." className="text-sm text-accent">
          카드 삭제
        </ConfirmButton>
      </form>
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-neutral-600">{label}</p>
      <p className="mt-1 font-semibold">{value}</p>
    </div>
  );
}

function Done({ label, undo }: { label: string; undo: () => Promise<void> }) {
  return (
    <form action={undo} className="flex items-center justify-between rounded-xl bg-white px-3 py-2.5 text-sm">
      <span>{label}</span>
      <button className="text-neutral-500">되돌리기</button>
    </form>
  );
}

function Checklist({ cardId, value }: { cardId: string; value: unknown }) {
  const items = parseChecklist(value);
  const done = items.filter((i) => i.done).length;
  return (
    <section className="mt-8">
      <div className="flex items-baseline justify-between">
        <h2 className="font-medium">수령 체크리스트</h2>
        {items.length > 0 && (
          <span className={`text-sm ${done === items.length ? "text-neutral-900" : "text-neutral-600"}`}>
            {done}/{items.length}
          </span>
        )}
      </div>
      <ul className="mt-2">
        {items.map((item, i) => (
          <li key={`${i}-${item.label}`} className="flex items-center gap-3 py-1.5">
            <form action={toggleChecklistItem.bind(null, cardId, i)} className="flex min-w-0 flex-1">
              <button className="flex min-w-0 flex-1 items-center gap-3 text-left text-sm">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs ${
                    item.done ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white"
                  }`}
                >
                  {item.done && "✓"}
                </span>
                <span className={item.done ? "text-neutral-500 line-through" : ""}>{item.label}</span>
              </button>
            </form>
            <form action={removeChecklistItem.bind(null, cardId, i)}>
              <button className="text-neutral-300 hover:text-neutral-600" aria-label="항목 삭제">
                ✕
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form action={addChecklistItem.bind(null, cardId)} className="mt-2 flex gap-2">
        <input name="label" required maxLength={100} placeholder="항목 추가 (예: 자동이체 등록)" className={`${input} min-w-0 flex-1`} />
        <button className="shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-sm">추가</button>
      </form>
    </section>
  );
}
