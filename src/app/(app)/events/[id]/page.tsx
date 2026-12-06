import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatMonthDay, formatWon } from "@/lib/format";
import { BenefitChange, NewBadge } from "@/components/benefit-change";
import { PAYOUT_LABEL } from "@/lib/payout";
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

  return (
    <article>
      <nav className="pt-6 pb-4">
        <Link href="/events" className="text-sm text-neutral-600">
          ← 목록
        </Link>
      </nav>

      <div className="flex items-center gap-4">
        {event.imagePath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/card-images/${event.imagePath}`} alt={event.cardName} className="h-24 w-24 object-contain" />
        )}
        <div>
          <p className="text-sm text-neutral-600">{event.issuer}</p>
          <h1 className="text-xl font-semibold">{event.cardName}</h1>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-lg font-semibold text-accent">
              1차 {event.primaryCashback !== null ? formatWon(event.primaryCashback) : "-"}
            </span>
            {past[0] ? (
              <BenefitChange
                current={event.primaryCashback}
                previous={past[0].primaryCashback}
                label={past[0].month ? `${Number(past[0].month.slice(5))}월` : "이전"}
              />
            ) : (
              event.cardKey && <NewBadge />
            )}
          </div>
          {event.promoText && <p className="text-sm text-neutral-600">{event.promoText}</p>}
        </div>
      </div>

      {summary ? (
        <SummaryCard summary={summary} />
      ) : (
      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 card p-4 text-sm">
        {event.conditionText && (
          <>
            <dt className="text-neutral-600">조건</dt>
            <dd>{event.conditionText}</dd>
          </>
        )}
        {event.startsAt && event.endsAt && (
          <>
            <dt className="text-neutral-600">행사 기간</dt>
            <dd>
              {formatMonthDay(event.startsAt)} ~ {formatMonthDay(event.endsAt)}
            </dd>
          </>
        )}
        {event.payoutMethod && (
          <>
            <dt className="text-neutral-600">지급 방식</dt>
            <dd>{PAYOUT_LABEL[event.payoutMethod]}</dd>
          </>
        )}
        {event.payoutText && (
          <>
            <dt className="text-neutral-600">혜택 제공일</dt>
            <dd>{event.payoutText}</dd>
          </>
        )}
      </dl>
      )}

      {past.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-medium text-neutral-600">지난 이벤트</h2>
          <ul className="mt-2 divide-y divide-neutral-200/70 card px-4 text-sm">
            {past.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3 py-2">
                <span className="shrink-0 text-neutral-600">{p.month?.replace("-", ".")}</span>
                <span className="min-w-0 flex-1 truncate text-neutral-600">{p.conditionText}</span>
                <span className="shrink-0 font-medium">
                  1차 {p.primaryCashback !== null ? formatWon(p.primaryCashback) : "-"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {event.benefitChanges.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-medium text-neutral-600">혜택 금액 변동</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {event.benefitChanges.map((c) => (
              <li key={c.id} className="flex justify-between">
                <span className="text-neutral-600">
                  {c.changedAt.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}
                </span>
                <span>
                  {c.fromAmount !== null ? formatWon(c.fromAmount) : "-"} →{" "}
                  {c.toAmount !== null ? formatWon(c.toAmount) : "-"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-neutral-600">이벤트 원문</h2>
          <a href={event.sourceUrl} target="_blank" rel="noreferrer" className="text-sm text-neutral-900 underline">
            카드고릴라에서 보기 ↗
          </a>
        </div>
        {event.rawText && (
          <details className="mt-2 card px-4 py-3">
            <summary className="cursor-pointer text-sm text-neutral-600">원문 펼쳐 보기</summary>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">{event.rawText}</p>
          </details>
        )}
      </section>

      <div className="mt-8 grid gap-2">
        <Link
          href={`/cards/new?event=${event.id}`}
          className="block rounded-xl bg-accent py-3.5 text-center text-sm font-medium text-white"
        >
          이 이벤트로 발급했어요
        </Link>
        <a
          href={event.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="block rounded-xl bg-white py-3.5 text-center text-sm font-medium"
        >
          카드고릴라에서 응모·발급하기
        </a>
      </div>
    </article>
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
    <section className="mt-6 card overflow-hidden p-4">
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
