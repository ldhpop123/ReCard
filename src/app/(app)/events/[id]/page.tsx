import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatMonthDay, formatWon } from "@/lib/format";
import { BenefitChange, NewBadge } from "@/components/benefit-change";
import { PAYOUT_LABEL } from "@/lib/payout";
import { daysUntil } from "@/lib/card-logic";
import { parseSummary, type Summary } from "@/lib/summary-schema";

export default function EventDetailPage({ params }: PageProps<"/events/[id]">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-500">불러오는 중…</p>}>
        <EventDetail params={params} />
      </Suspense>
    </main>
  );
}

async function EventDetail({ params }: { params: PageProps<"/events/[id]">["params"] }) {
  await requireSession();
  const { id } = await params;
  const event = await prisma.event.findUnique({
    where: { id },
    include: { benefitChanges: { orderBy: { changedAt: "desc" }, take: 10 } },
  });
  if (!event) notFound();

  // LLM 정리 결과 (원문 해시 기준). 없으면 수집기가 뽑은 정보만 보여준다.
  const summaryRow = await prisma.eventSummary.findUnique({ where: { contentHash: event.contentHash } });
  const summary = parseSummary(summaryRow?.data);

  // 같은 카드의 지난 이벤트(달별 1차 캐시백)
  const past = event.cardKey
    ? await prisma.event.findMany({
        where: { source: "cardgorilla-past", cardKey: event.cardKey },
        select: { id: true, month: true, primaryCashback: true, conditionText: true },
        orderBy: { month: "desc" },
      })
    : [];

  const daysLeft = event.endsAt ? daysUntil(event.endsAt, new Date()) : null;
  // 지난 이벤트 막대 그래프의 기준 (지금 + 지난달들 중 가장 큰 1차)
  const maxPrimary = Math.max(event.primaryCashback ?? 0, ...past.map((p) => p.primaryCashback ?? 0), 1);

  return (
    <article>
      <nav className="pt-6 pb-4">
        <Link href="/events" className="text-sm text-neutral-600">
          ← 목록
        </Link>
      </nav>

      {/* 머리: 어두운 카드 */}
      <section className="overflow-hidden rounded-3xl bg-neutral-900 text-white">
        <div className="flex justify-center bg-white/5 py-6">
          {event.imagePath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/card-images/${event.imagePath}`} alt={event.cardName} className="h-36 w-36 object-contain drop-shadow-xl" />
          ) : (
            <div className="h-36 w-24 rounded-xl bg-white/10" />
          )}
        </div>
        <div className="p-5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-neutral-400">{event.issuer}</span>
            {event.payoutMethod && (
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-neutral-200">{PAYOUT_LABEL[event.payoutMethod]}</span>
            )}
            {daysLeft !== null && daysLeft >= 0 && (
              <span className={`rounded-full px-2 py-0.5 ${daysLeft <= 3 ? "bg-accent text-white" : "bg-white/10 text-neutral-200"}`}>
                마감 D-{daysLeft}
              </span>
            )}
          </div>
          <h1 className="mt-1.5 text-xl font-semibold leading-snug">{event.cardName}</h1>

          <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/10 pt-4">
            <div>
              <p className="text-xs text-neutral-400">1차 캐시백</p>
              <p className="mt-0.5 text-3xl font-semibold tracking-tight text-accent-light">
                {event.primaryCashback !== null ? formatWon(event.primaryCashback) : "-"}
              </p>
            </div>
            <div className="text-right">
              {past[0] ? (
                <BenefitChange
                  current={event.primaryCashback}
                  previous={past[0].primaryCashback}
                  label={past[0].month ? `${Number(past[0].month.slice(5))}월` : "이전"}
                />
              ) : (
                event.cardKey && <NewBadge />
              )}
              {event.promoText && <p className="mt-1 text-xs text-neutral-400">{event.promoText}</p>}
            </div>
          </div>
        </div>
      </section>

      {summary ? (
        <SummaryCard summary={summary} />
      ) : (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 card p-4 text-sm">
          {event.conditionText && <Row label="조건">{event.conditionText}</Row>}
          {event.startsAt && event.endsAt && (
            <Row label="행사 기간">
              {formatMonthDay(event.startsAt)} ~ {formatMonthDay(event.endsAt)}
            </Row>
          )}
          {event.payoutText && <Row label="혜택 제공일">{event.payoutText}</Row>}
        </dl>
      )}

      {/* 지난 이벤트: 달별 1차 캐시백 막대 */}
      {past.length > 0 && (
        <section className="mt-4 card p-4">
          <h2 className="text-base font-semibold">지난 이벤트</h2>
          <ul className="mt-3 space-y-2.5">
            <PastBar label="이번 달" amount={event.primaryCashback} max={maxPrimary} current />
            {past.map((p) => (
              <PastBar key={p.id} label={`${Number(p.month?.slice(5))}월`} amount={p.primaryCashback} max={maxPrimary} note={p.conditionText} />
            ))}
          </ul>
        </section>
      )}

      {event.benefitChanges.length > 0 && (
        <section className="mt-4 card p-4">
          <h2 className="text-base font-semibold">혜택 금액 변동</h2>
          <ul className="mt-2 divide-y divide-neutral-200/70 text-sm">
            {event.benefitChanges.map((c) => (
              <li key={c.id} className="flex justify-between py-2">
                <span className="text-neutral-600">{c.changedAt.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}</span>
                <span>
                  {c.fromAmount !== null ? formatWon(c.fromAmount) : "-"} → {c.toAmount !== null ? formatWon(c.toAmount) : "-"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-4 card p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold">이벤트 원문</h2>
          <a href={event.sourceUrl} target="_blank" rel="noreferrer" className="text-sm text-neutral-700 underline">
            카드고릴라에서 보기 ↗
          </a>
        </div>
        {event.rawText && (
          <details className="mt-2">
            <summary className="cursor-pointer text-sm text-neutral-600">원문 펼쳐 보기</summary>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">{event.rawText}</p>
          </details>
        )}
      </section>

      {/* 아래 고정 버튼 대신 마지막에 두 버튼 */}
      <div className="mt-6 grid grid-cols-[3fr_2fr] gap-2">
        <Link href={`/cards/new?event=${event.id}`} className="rounded-2xl bg-accent py-3.5 text-center text-sm font-medium text-white active:opacity-90">
          이 이벤트로 발급했어요
        </Link>
        <a href={event.sourceUrl} target="_blank" rel="noreferrer" className="card py-3.5 text-center text-sm font-medium active:bg-neutral-50">
          응모·발급하기 ↗
        </a>
      </div>
    </article>
  );
}

function PastBar({
  label,
  amount,
  max,
  note,
  current = false,
}: {
  label: string;
  amount: number | null;
  max: number;
  note?: string | null;
  current?: boolean;
}) {
  return (
    <li>
      <div className="flex items-center gap-3 text-sm">
        <span className={`w-12 shrink-0 ${current ? "font-medium" : "text-neutral-600"}`}>{label}</span>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100">
          <div
            className={`h-full rounded-full ${current ? "bg-neutral-900" : "bg-neutral-300"}`}
            style={{ width: `${((amount ?? 0) / max) * 100}%` }}
          />
        </div>
        <span className={`w-16 shrink-0 text-right ${current ? "font-semibold" : "text-neutral-700"}`}>
          {amount !== null ? formatWon(amount) : "-"}
        </span>
      </div>
      {note && <p className="mt-0.5 truncate pl-[60px] text-xs text-neutral-500">{note}</p>}
    </li>
  );
}

// "2026-12-31" → "12.31"
function md(ymd: string | null) {
  if (!ymd) return null;
  const [, m, d] = ymd.split("-");
  return `${Number(m)}.${Number(d)}`;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-neutral-600">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

// LLM이 원문을 정리한 "한눈에 보기"
function SummaryCard({ summary: s }: { summary: Summary }) {
  const p = s.primary;
  return (
    <section className="mt-4 card overflow-hidden p-4">
      {/* 머리: 한 줄 요약을 어두운 띠에 */}
      <p className="-mx-4 -mt-4 mb-1 bg-neutral-900 px-4 py-3 font-medium text-white">{s.headline}</p>

      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {(p.cashbackWon !== null || p.condition) && (
          <Row label="1차 혜택">
            {p.cashbackWon !== null && <b className="font-semibold text-accent">{formatWon(p.cashbackWon)}</b>}
            {p.condition && <span className="text-neutral-600"> · {p.condition}</span>}
          </Row>
        )}
        {(p.spendStart || p.spendEnd) && (
          <Row label="실적 기간">
            {md(p.spendStart) ?? "?"} ~ {md(p.spendEnd) ?? "?"}
            {p.spendType && <span className="text-neutral-600"> ({p.spendType})</span>}
          </Row>
        )}
        {s.applyBy && <Row label="응모 마감">{md(s.applyBy)}</Row>}
        {(s.payout.method || s.payout.when) && (
          <Row label="받는 방법">
            {[s.payout.method, s.payout.when].filter(Boolean).join(" · ")}
          </Row>
        )}
        {(s.keepMonths !== null || s.clawback) && (
          <Row label="유지 조건">
            {s.keepMonths !== null && `${s.keepMonths}개월 `}
            {s.clawback && <span className="text-neutral-600">{s.clawback}</span>}
          </Row>
        )}
        {s.newCustomerRule && <Row label="신규 기준">{s.newCustomerRule}</Row>}
      </dl>

      {s.requirements.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-medium text-neutral-600">꼭 할 일</p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {s.requirements.map((r) => (
              <li key={r}>· {r}</li>
            ))}
          </ul>
        </div>
      )}

      {s.extras.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-medium text-neutral-600">추가 혜택</p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {s.extras.map((x) => (
              <li key={x.title} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {x.title}
                  {x.condition && <span className="text-neutral-600"> · {x.condition}</span>}
                </span>
                {x.cashbackWon !== null && <span className="shrink-0">{formatWon(x.cashbackWon)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {s.excluded.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-medium text-neutral-600">실적·대상 제외</p>
          <p className="mt-1 text-sm text-neutral-600">{s.excluded.join(" · ")}</p>
        </div>
      )}

      <p className="mt-4 text-xs text-neutral-500">
        AI가 원문을 정리한 내용이라 틀릴 수 있어요. 정확한 조건은 원문을 확인하세요.
        {s.unclear.length > 0 && ` 확실하지 않은 점: ${s.unclear.join(", ")}`}
      </p>
    </section>
  );
}
