import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatMonthDay, formatWon } from "@/lib/format";
import { daysUntil, issuerAvailability, profit } from "@/lib/card-logic";
import { buildAgenda, type AgendaItem } from "@/lib/agenda";
import { PAYOUT_LABEL } from "@/lib/payout";

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <header className="pt-6 pb-3">
        <h1 className="text-xl font-semibold tracking-tight"><span className="text-accent">RE:</span>card</h1>
      </header>
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-400">불러오는 중…</p>}>
        <Home />
      </Suspense>
    </main>
  );
}

async function Home() {
  const session = await requireSession();
  const now = new Date();
  const [cards, events] = await Promise.all([
    prisma.card.findMany({ where: { userId: session.user.id }, include: { spends: true } }),
    prisma.event.findMany({
      where: { source: "cardgorilla", status: "ACTIVE", primaryCashback: { not: null } },
      orderBy: { primaryCashback: "desc" },
      take: 40,
    }),
  ]);

  // 돈 요약
  const received = cards.reduce((s, c) => s + (c.benefitReceivedAmount ?? 0), 0);
  const fees = cards.reduce((s, c) => s + c.annualFee, 0);
  const upcoming = cards
    .filter((c) => !c.benefitReceivedAt && !c.cancelledAt)
    .reduce((s, c) => s + Math.max(0, profit(c, now).expected + c.annualFee), 0);
  const net = received - fees;

  const agenda = buildAgenda(cards, now);

  // 지금 받을 수 있는 1차 캐시백 큰 이벤트 3개 (보유 중·재발급 제한 중인 카드사 제외, 카드사별 1개)
  const availability = issuerAvailability(cards, now);
  const top: typeof events = [];
  for (const e of events) {
    if (availability.get(e.issuer)?.available === false) continue;
    if (top.some((t) => t.issuer === e.issuer)) continue;
    top.push(e);
    if (top.length === 3) break;
  }

  return (
    <>
      <section className="rounded-2xl bg-white p-5">
        <p className="text-sm text-neutral-500">누적 순이익</p>
        <p className="mt-1 text-3xl font-semibold tracking-tight">
          {net < 0 ? "−" : net > 0 ? "+" : ""}
          {formatWon(Math.abs(net))}
        </p>
        <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
          <Money label="받은 혜택" value={received} />
          <Money label="받을 예정" value={upcoming} />
          <Money label="낸 연회비" value={fees} />
        </dl>
      </section>

      <section className="mt-8">
        <h2 className="font-medium">챙길 것</h2>
        {agenda.length === 0 ? (
          <p className="mt-3 rounded-2xl bg-white px-4 py-5 text-center text-sm text-neutral-500">
            {cards.length === 0 ? "카드를 등록하면 마감일과 할 일을 여기서 알려드려요." : "앞으로 2주 안에 챙길 일이 없어요."}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-neutral-100 rounded-2xl bg-white px-4">
            {agenda.map((item) => (
              <AgendaRow key={item.key} item={item} now={now} />
            ))}
          </ul>
        )}
      </section>

      {top.length > 0 && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <h2 className="font-medium">지금 받을 수 있는 캐시백</h2>
            <Link href="/events?available=1" className="text-sm text-neutral-500">
              전체 보기
            </Link>
          </div>
          <ul className="mt-2 divide-y divide-neutral-100 rounded-2xl bg-white px-4">
            {top.map((e) => (
              <li key={e.id}>
                <Link href={`/events/${e.id}`} className="flex items-center gap-3 py-3 active:bg-neutral-50">
                  {e.imagePath ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/card-images/${e.imagePath}`} alt="" className="h-12 w-12 shrink-0 object-contain" />
                  ) : (
                    <div className="h-12 w-12 shrink-0 rounded-md bg-neutral-100" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-neutral-500">
                      {e.issuer}
                      {e.payoutMethod && ` · ${PAYOUT_LABEL[e.payoutMethod]}`}
                    </p>
                    <p className="truncate text-sm font-medium">{e.cardName}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold">1차 {formatWon(e.primaryCashback ?? 0)}</p>
                    {e.endsAt && <p className="text-xs text-neutral-400">~{formatMonthDay(e.endsAt)}</p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Money({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="mt-0.5 font-medium">{formatWon(value)}</dd>
    </div>
  );
}

const TONE: Record<AgendaItem["tone"], string> = {
  urgent: "bg-accent",
  normal: "bg-neutral-400",
  good: "bg-neutral-900",
};

function AgendaRow({ item, now }: { item: AgendaItem; now: Date }) {
  const days = item.due ? daysUntil(item.due, now) : null;
  return (
    <li>
      <Link href={item.href} className="flex items-center gap-3 py-3 active:bg-neutral-50">
        <span className={`h-2 w-2 shrink-0 rounded-full ${TONE[item.tone]}`} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{item.text}</p>
          <p className="truncate text-xs text-neutral-500">{item.title}</p>
        </div>
        <span className={`shrink-0 text-sm ${item.tone === "urgent" ? "font-medium text-accent" : "text-neutral-500"}`}>
          {days === null ? "지금" : days <= 0 ? "오늘" : `D-${days}`}
        </span>
      </Link>
    </li>
  );
}
