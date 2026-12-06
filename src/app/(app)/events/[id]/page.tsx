import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatMonthDay, formatWon } from "@/lib/format";
import { BenefitChange, NewBadge } from "@/components/benefit-change";
import { PAYOUT_LABEL } from "@/lib/payout";

export default function EventDetailPage({ params }: PageProps<"/events/[id]">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-400">불러오는 중…</p>}>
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
        <Link href="/events" className="text-sm text-neutral-500">
          ← 목록
        </Link>
      </nav>

      <div className="flex items-center gap-4">
        {event.imagePath && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/card-images/${event.imagePath}`} alt={event.cardName} className="h-24 w-24 object-contain" />
        )}
        <div>
          <p className="text-sm text-neutral-500">{event.issuer}</p>
          <h1 className="text-xl font-semibold">{event.cardName}</h1>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-lg font-semibold">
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
          {event.promoText && <p className="text-sm text-neutral-500">{event.promoText}</p>}
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl border border-neutral-200 p-4 text-sm">
        {event.conditionText && (
          <>
            <dt className="text-neutral-500">조건</dt>
            <dd>{event.conditionText}</dd>
          </>
        )}
        {event.startsAt && event.endsAt && (
          <>
            <dt className="text-neutral-500">행사 기간</dt>
            <dd>
              {formatMonthDay(event.startsAt)} ~ {formatMonthDay(event.endsAt)}
            </dd>
          </>
        )}
        {event.payoutMethod && (
          <>
            <dt className="text-neutral-500">지급 방식</dt>
            <dd>{PAYOUT_LABEL[event.payoutMethod]}</dd>
          </>
        )}
        {event.payoutText && (
          <>
            <dt className="text-neutral-500">혜택 제공일</dt>
            <dd>{event.payoutText}</dd>
          </>
        )}
      </dl>

      {past.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-medium text-neutral-500">지난 이벤트</h2>
          <ul className="mt-2 divide-y divide-neutral-100 text-sm">
            {past.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3 py-2">
                <span className="shrink-0 text-neutral-500">{p.month?.replace("-", ".")}</span>
                <span className="min-w-0 flex-1 truncate text-neutral-500">{p.conditionText}</span>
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
          <h2 className="text-sm font-medium text-neutral-500">혜택 금액 변동</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {event.benefitChanges.map((c) => (
              <li key={c.id} className="flex justify-between">
                <span className="text-neutral-500">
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
          <h2 className="text-sm font-medium text-neutral-500">이벤트 원문</h2>
          <a href={event.sourceUrl} target="_blank" rel="noreferrer" className="text-sm text-neutral-900 underline">
            카드고릴라에서 보기 ↗
          </a>
        </div>
        {event.rawText && (
          <details className="mt-2 rounded-xl border border-neutral-200 px-4 py-3">
            <summary className="cursor-pointer text-sm text-neutral-600">원문 펼쳐 보기</summary>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">{event.rawText}</p>
          </details>
        )}
      </section>

      <div className="mt-8 grid gap-2">
        <Link
          href={`/cards/new?event=${event.id}`}
          className="block rounded-xl bg-neutral-900 py-3.5 text-center text-sm font-medium text-white"
        >
          이 이벤트로 발급했어요
        </Link>
        <a
          href={event.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="block rounded-xl border border-neutral-200 py-3.5 text-center text-sm font-medium"
        >
          카드고릴라에서 응모·발급하기
        </a>
      </div>
    </article>
  );
}
