import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatWon } from "@/lib/format";
import { toDateInput } from "@/lib/issuers";
import {
  lastUsedAt,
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
  suspendCard,
  toggleChecklistItem,
  undoCardState,
} from "../actions";
import { parseChecklist } from "@/lib/checklist";
import { reissueRuleFor } from "@/lib/issuers";
import { StatusChip } from "../status-chip";
import { cardImagePaths } from "@/lib/card-images";
import { CardThumb } from "@/components/card-thumb";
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

  const imagePath = (await cardImagePaths([card])).get(card.id);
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

  // 이 카드의 다음 할 일 한 줄
  const next: { text: string; urgent: boolean } | null = (() => {
    const d = daysUntil(card.spendDeadline, now);
    switch (status) {
      case "SPENDING":
        return { text: `실적 ${formatWon(progress.remaining)} 더 쓰기 · D-${Math.max(0, d)}`, urgent: d <= 3 };
      case "WAITING":
        return {
          text: card.expectedPayoutAt ? `혜택 기다리는 중 · ${fmtDate(card.expectedPayoutAt)} 예정` : "실적 달성, 혜택 기다리는 중",
          urgent: false,
        };
      case "FAILED":
        return { text: "실적 마감이 지났어요", urgent: true };
      case "KEEPING":
        return { text: `유지 조건 끝까지 D-${daysUntil(retentionEnd, now)} · 그 전엔 탈회하지 마세요`, urgent: false };
      case "CANCELABLE":
        return { text: "유지 조건이 끝났어요 · 다음 연회비 전에 정리", urgent: true };
      default:
        return null;
    }
  })();
  const net = card.benefitReceivedAt ? p.net : p.expected;
  const nextDate = timeline.find((t) => t.date > now);

  return (
    <article>
      <nav className="flex items-center justify-between pt-6 pb-4 text-sm">
        <Link href="/cards" className="text-neutral-600">
          ← 내 카드
        </Link>
        <Link href={`/cards/${card.id}/edit`} className="rounded-full bg-white px-3 py-1 text-neutral-700">
          수정
        </Link>
      </nav>

      {/* 카드 머리: 어두운 카드 */}
      <section className="rounded-3xl bg-neutral-900 p-5 text-white">
        <div className="flex items-center gap-4">
          <div className="rounded-2xl bg-white/5 p-1">
            <CardThumb path={imagePath} size="lg" />
          </div>
          <div className="min-w-0">
            <p className="text-sm text-neutral-400">{card.issuer}</p>
            <h1 className="text-xl font-semibold leading-snug">{card.name}</h1>
            <div className="mt-2">
              <StatusChip status={status} />
            </div>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-3 border-t border-white/10 pt-4">
          <Stat label={card.benefitReceivedAt ? "받은 혜택" : "받을 혜택"} value={formatWon(card.benefitReceivedAmount ?? card.benefitAmount)} />
          <Stat label="연회비" value={formatWon(card.annualFee)} />
          <Stat
            label={card.benefitReceivedAt ? "순이익" : "예상 순이익"}
            value={`${net < 0 ? "−" : net > 0 ? "+" : ""}${formatWon(Math.abs(net))}`}
            strong
          />
        </dl>
      </section>

      {next && (
        <p
          className={`mt-3 rounded-2xl px-4 py-3 text-sm font-medium ${
            next.urgent ? "bg-accent-soft text-accent" : "card text-neutral-800"
          }`}
        >
          {next.text}
        </p>
      )}

      {/* 실적 */}
      <SectionCard
        title="실적"
        aside={`${card.spendTargetType === "MONTHLY" ? "매달 " : ""}${formatWon(card.spendTarget)} · ~${fmtDate(card.spendDeadline)}`}
      >
        <p className="mt-3 flex items-baseline justify-between">
          <span className="text-2xl font-semibold tracking-tight">
            {formatWon(progress.spent)}
            <span className="ml-1 text-sm font-normal text-neutral-600">
              / {formatWon(progress.target)}
              {card.spendTargetType === "MONTHLY" && " (이번 달)"}
            </span>
          </span>
          <span className={`text-sm font-medium ${progress.met ? "text-neutral-900" : "text-neutral-600"}`}>
            {progress.met ? "달성" : `${formatWon(progress.remaining)} 남음`}
          </span>
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-200">
          <div
            className={`h-full rounded-full ${progress.met ? "bg-neutral-500" : "bg-neutral-900"}`}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
        {progress.months && (
          <ul className="mt-3 flex flex-wrap gap-1.5 text-xs">
            {progress.months.map((m) => (
              <li key={m.month} className={`rounded-full px-2.5 py-1 ${m.met ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700"}`}>
                {Number(m.month.slice(5))}월 {formatWon(m.spent)}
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
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-neutral-600">사용 내역 {card.spends.length}건</summary>
            <ul className="mt-2 divide-y divide-neutral-200/70 text-sm">
              {card.spends.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2">
                  <span className="text-neutral-600">{fmtDate(s.spentAt)}</span>
                  <span className="flex items-center gap-3">
                    {formatWon(s.amount)}
                    <form action={deleteSpend.bind(null, card.id, s.id)}>
                      <button className="text-neutral-400 hover:text-neutral-700" aria-label="삭제">
                        ✕
                      </button>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </SectionCard>

      {/* 수령 유의사항 체크리스트 */}
      <Checklist cardId={card.id} value={card.checklist} />

      {/* 날짜 */}
      <SectionCard title="날짜">
        <ol className="mt-3">
          {timeline.map((t, i) => {
            const past = t.date <= now;
            const isNext = t === nextDate;
            return (
              <li key={t.label} className="relative flex items-center gap-3 pb-3 last:pb-0">
                {/* 세로선 */}
                {i < timeline.length - 1 && <span className="absolute left-[5px] top-4 h-full w-px bg-neutral-200" />}
                <span
                  className={`relative z-10 h-[11px] w-[11px] shrink-0 rounded-full border-2 ${
                    past ? "border-neutral-300 bg-neutral-300" : isNext ? "border-neutral-900 bg-white" : "border-neutral-900 bg-neutral-900"
                  }`}
                />
                <span className={`flex-1 text-sm ${past ? "text-neutral-500" : "font-medium"}`}>{t.label}</span>
                <span className={`text-sm ${past ? "text-neutral-500" : ""}`}>{fmtDate(t.date)}</span>
                {!past && (
                  <span className={`w-14 rounded-full py-0.5 text-center text-xs font-medium ${isNext ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700"}`}>
                    D-{daysUntil(t.date, now)}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </SectionCard>

      {/* 혜택·해지 */}
      <SectionCard title="혜택·해지">
        <div className="mt-3 space-y-2">
          {card.benefitReceivedAt ? (
            <Done label={`혜택 ${formatWon(card.benefitReceivedAmount ?? 0)} 받음 · ${fmtDate(card.benefitReceivedAt)}`} undo={undoCardState.bind(null, card.id, "benefit")} />
          ) : (
            <form action={markBenefitReceived.bind(null, card.id)} className="flex gap-2">
              <input type="number" inputMode="numeric" name="amount" defaultValue={card.benefitAmount} required min={0} className={`${input} min-w-0 flex-1`} />
              <input type="date" name="receivedAt" defaultValue={today} required className={`${input} w-36`} />
              <button className="shrink-0 rounded-lg bg-neutral-900 px-3 text-sm font-medium text-white">받음</button>
            </form>
          )}
          {!card.cancelledAt &&
            (card.suspendedAt ? (
              <Done label={`정지함 · ${fmtDate(card.suspendedAt)}`} undo={undoCardState.bind(null, card.id, "suspend")} />
            ) : (
              <form action={suspendCard.bind(null, card.id)} className="flex gap-2">
                <input type="date" name="suspendedAt" defaultValue={today} required className={`${input} min-w-0 flex-1`} />
                <button className="shrink-0 rounded-lg border border-neutral-300 bg-white px-3 text-sm">정지</button>
              </form>
            ))}
          {card.cancelledAt ? (
            <Done label={`해지함 · ${fmtDate(card.cancelledAt)}`} undo={undoCardState.bind(null, card.id, "cancel")} />
          ) : (
            <form action={cancelCard.bind(null, card.id)} className="flex gap-2">
              <input type="date" name="cancelledAt" defaultValue={today} required className={`${input} min-w-0 flex-1`} />
              <ConfirmButton
                message={now < retentionEnd ? `유지 조건(${fmtDate(retentionEnd)}) 전입니다. 해지하면 혜택이 환수될 수 있어요. 해지로 표시할까요?` : "해지로 표시할까요?"}
                className="shrink-0 rounded-lg border border-neutral-300 bg-white px-3 text-sm"
              >
                해지
              </ConfirmButton>
            </form>
          )}
        </div>
      </SectionCard>

      <ReissueGuide card={card} reissueAt={reissueAt} retentionEnd={retentionEnd} now={now} />

      {card.memo && (
        <SectionCard title="메모">
          <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-700">{card.memo}</p>
        </SectionCard>
      )}

      <div className="mt-6 flex items-center justify-between px-1 text-sm">
        {card.event ? (
          <Link href={`/events/${card.event.id}`} className="text-neutral-700 underline">
            이벤트 원문 보기
          </Link>
        ) : (
          <span />
        )}
        <form action={deleteCard.bind(null, card.id)}>
          <ConfirmButton message="이 카드를 삭제할까요? 사용액 기록도 함께 지워집니다." className="text-accent">
            카드 삭제
          </ConfirmButton>
        </form>
      </div>
    </article>
  );
}

// 다시 신규로 받으려면: 카드사 기준(이용 이력 / 탈회)에 따라 설명한다.
function ReissueGuide({
  card,
  reissueAt,
  retentionEnd,
  now,
}: {
  card: Parameters<typeof lastUsedAt>[0] & { issuer: string; reissueBlockMonths: number; suspendedAt: Date | null; cancelledAt: Date | null };
  reissueAt: Date;
  retentionEnd: Date;
  now: Date;
}) {
  const rule = reissueRuleFor(card.issuer);
  const months = card.reissueBlockMonths;
  const days = daysUntil(reissueAt, now);
  return (
    <SectionCard title="다시 신규로 받으려면" aside={rule.basis === "USAGE" ? "이용 이력 기준" : "탈회 기준"}>
      <p className="mt-3 flex items-baseline justify-between">
        <span className="text-xl font-semibold tracking-tight">{fmtDate(reissueAt)}</span>
        <span className={`text-sm font-medium ${days <= 0 ? "text-neutral-900" : "text-neutral-600"}`}>
          {days <= 0 ? "지금 가능" : `D-${days}`}
        </span>
      </p>
      <p className="mt-1 text-xs text-neutral-600">{card.issuer} 신규 기준: {rule.rule}</p>
      <ul className="mt-3 space-y-1.5 text-sm text-neutral-800">
        {rule.basis === "USAGE" ? (
          <>
            <li>· 카드는 해지하지 않아도 돼요. 마지막 사용일({fmtDate(lastUsedAt(card))})부터 {months}개월 동안 결제가 없으면 돼요.</li>
            <li>· 통신비·교통·구독 같은 정기결제도 결제 이력으로 쳐요. 미리 다른 카드로 옮기세요.</li>
            {rule.cancelCounts && <li>· 이 카드사는 탈회 이력도 봐요. 탈회하면 그날부터 다시 {months}개월을 기다려야 해요.</li>}
            <li>· 환수를 피하려면 유지 조건({fmtDate(retentionEnd)})까지는 탈회하지 마세요.</li>
          </>
        ) : (
          <>
            <li>· 이 카드사는 탈회하고 {months}개월이 지나야 신규로 인정돼요. 갖고 있는 동안은 안 돼요.</li>
            <li>· 정지는 카드를 갖고 있는 상태라 도움이 안 돼요.{card.suspendedAt ? " (지금 정지 중)" : ""}</li>
            <li>· 유지 조건({fmtDate(retentionEnd)}) 전에 탈회하면 혜택이 환수될 수 있어요.</li>
            {!card.cancelledAt && <li>· 날짜는 유지 조건이 끝나는 날 탈회한다고 보고 어림한 거예요.</li>}
          </>
        )}
      </ul>
    </SectionCard>
  );
}

function SectionCard({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 card p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside && <span className="text-xs text-neutral-600">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-neutral-400">{label}</dt>
      <dd className={`mt-1 ${strong ? "text-lg font-semibold" : "font-medium"}`}>{value}</dd>
    </div>
  );
}

function Done({ label, undo }: { label: string; undo: () => Promise<void> }) {
  return (
    <form action={undo} className="flex items-center justify-between rounded-xl bg-neutral-100 px-3 py-2.5 text-sm">
      <span>{label}</span>
      <button className="text-neutral-500">되돌리기</button>
    </form>
  );
}

function Checklist({ cardId, value }: { cardId: string; value: unknown }) {
  const items = parseChecklist(value);
  const done = items.filter((i) => i.done).length;
  return (
    <section className="mt-4 card p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-semibold">수령 체크리스트</h2>
        {items.length > 0 && (
          <span className={`text-xs font-medium ${done === items.length ? "text-neutral-900" : "text-neutral-600"}`}>
            {done}/{items.length}
          </span>
        )}
      </div>
      {items.length > 0 && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-neutral-200">
          <div className="h-full rounded-full bg-neutral-900" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}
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
