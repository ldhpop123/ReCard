import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatWon } from "@/lib/format";
import { cardStatus, daysUntil, profit, spendProgress } from "@/lib/card-logic";
import { StatusChip } from "./status-chip";
import { cardImagePaths } from "@/lib/card-images";
import { CardThumb } from "@/components/card-thumb";
import { CardTimeline } from "./timeline";

export default function CardsPage({ searchParams }: PageProps<"/cards">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <header className="flex items-end justify-between pt-6 pb-3">
        <h1 className="text-xl font-semibold tracking-tight">내 카드</h1>
        <Link href="/cards/new" className="rounded-full bg-accent px-4 py-2 text-sm font-medium text-white">
          + 등록
        </Link>
      </header>
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-500">불러오는 중…</p>}>
        <CardList searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function CardList({ searchParams }: { searchParams: PageProps<"/cards">["searchParams"] }) {
  const session = await requireSession();
  const { show } = await searchParams;
  const showCancelled = show === "cancelled";

  const cards = await prisma.card.findMany({
    where: { userId: session.user.id },
    include: { spends: { select: { amount: true, spentAt: true } }, event: { select: { imagePath: true } } },
    orderBy: { issuedAt: "desc" },
  });
  const images = await cardImagePaths(cards);
  const now = new Date();
  const rows = cards.map((c) => ({ card: c, status: cardStatus(c, now), progress: spendProgress(c, now), profit: profit(c, now) }));
  const active = rows.filter((r) => r.status !== "CANCELLED");
  const shown = showCancelled ? rows.filter((r) => r.status === "CANCELLED") : active;

  const totalNet = rows.reduce((s, r) => s + r.profit.net, 0);
  const totalExpected = rows.reduce((s, r) => s + r.profit.expected, 0);

  return (
    <>
      <section className="rounded-2xl bg-neutral-900 p-5 text-white">
        <p className="text-sm text-neutral-400">누적 순이익</p>
        <p className="mt-1 text-3xl font-semibold tracking-tight">{signedWon(totalNet)}</p>
        <p className="mt-1 text-sm text-neutral-400">받을 혜택까지 포함하면 {signedWon(totalExpected)}</p>
      </section>

      {/* 카드별 기간 막대 (진행 중 화면에서 바로) */}
      {!showCancelled && <CardTimeline cards={cards} images={images} now={now} part="bars" />}

      <nav className="mt-4 flex gap-2">
        <Tab href="/cards" label={`진행 중 ${active.length}`} active={!showCancelled} />
        <Tab href="/cards?show=cancelled" label={`해지됨 ${rows.length - active.length}`} active={showCancelled} />
      </nav>

      {shown.length === 0 ? (
        <div className="py-14 text-center text-sm text-neutral-500">
          {showCancelled ? "해지한 카드가 없습니다." : (
            <>
              등록한 카드가 없습니다.
              <br />
              <Link href="/events" className="mt-2 inline-block text-neutral-900 underline">
                이벤트에서 골라 등록하기
              </Link>
            </>
          )}
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-neutral-200/70 card px-4">
          {shown.map(({ card, status, progress, profit: p }) => {
            const ratio = progress.target > 0 ? Math.min(1, progress.spent / progress.target) : 1;
            const dday = daysUntil(card.spendDeadline, now);
            return (
              <li key={card.id}>
                <Link href={`/cards/${card.id}`} className="block py-4 active:bg-neutral-50">
                  <div className="flex items-center justify-between gap-3">
                    <CardThumb path={images.get(card.id)} />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-neutral-600">{card.issuer}</p>
                      <p className="truncate font-medium">{card.name}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <StatusChip status={status} />
                      <p className="mt-1 text-sm font-medium">{signedWon(card.benefitReceivedAt ? p.net : p.expected)}</p>
                    </div>
                  </div>
                  {status === "SPENDING" && (
                    <div className="mt-3">
                      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
                        <div className="h-full rounded-full bg-neutral-900" style={{ width: `${ratio * 100}%` }} />
                      </div>
                      <p className="mt-1.5 flex justify-between text-xs text-neutral-600">
                        <span>
                          {formatWon(progress.spent)} / {formatWon(progress.target)}
                          {card.spendTargetType === "MONTHLY" && " (이번 달)"}
                        </span>
                        <span className={dday <= 3 ? "font-medium text-accent" : ""}>
                          {formatWon(progress.remaining)} 남음 · D-{Math.max(0, dday)}
                        </span>
                      </p>
                    </div>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {/* 다가오는 일정 (진행 중 화면 아래) */}
      {!showCancelled && <CardTimeline cards={cards} images={images} now={now} part="upcoming" />}
    </>
  );
}

function signedWon(n: number) {
  return `${n < 0 ? "−" : n > 0 ? "+" : ""}${formatWon(Math.abs(n))}`;
}

function Tab({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3.5 py-1.5 text-sm ${active ? "bg-neutral-900 text-white" : "bg-white text-neutral-600"}`}
    >
      {label}
    </Link>
  );
}
