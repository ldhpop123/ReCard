import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatMonthDay, formatWon } from "@/lib/format";
import { cardStatus, daysUntil, issuerAvailability, profit, spendProgress } from "@/lib/card-logic";
import { buildAgenda, type AgendaItem } from "@/lib/agenda";
import { PAYOUT_LABEL } from "@/lib/payout";
import { cardImagePaths } from "@/lib/card-images";
import { CardThumb } from "@/components/card-thumb";
import { StatusChip } from "../cards/status-chip";
import { parseSummary } from "@/lib/summary-schema";
import { CrawlWarning } from "@/components/crawl-warning";

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-500">불러오는 중…</p>}>
        <Home />
      </Suspense>
    </main>
  );
}

// "12월 6일 토요일" (한국 시간)
function today() {
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "long" }).format(
    new Date(),
  );
}

async function Home() {
  const session = await requireSession();
  const now = new Date();
  const [cards, events] = await Promise.all([
    prisma.card.findMany({
      where: { userId: session.user.id },
      include: { spends: true, event: { select: { imagePath: true, contentHash: true } } },
      orderBy: { spendDeadline: "asc" },
    }),
    prisma.event.findMany({
      where: { source: "cardgorilla", status: "ACTIVE", primaryCashback: { not: null } },
      orderBy: { primaryCashback: "desc" },
      take: 40,
    }),
  ]);
  const images = await cardImagePaths(cards);

  // 돈 요약
  const received = cards.reduce((s, c) => s + (c.benefitReceivedAmount ?? 0), 0);
  const fees = cards.reduce((s, c) => s + c.annualFee, 0);
  const upcoming = cards
    .filter((c) => !c.benefitReceivedAt && !c.cancelledAt)
    .reduce((s, c) => s + Math.max(0, profit(c, now).expected + c.annualFee), 0);
  const net = received - fees;

  // 응모 마감: 카드가 연결된 이벤트의 LLM 정리에서
  const hashes = cards.map((c) => c.event?.contentHash).filter((h): h is string => !!h);
  const summaries = hashes.length
    ? await prisma.eventSummary.findMany({ where: { contentHash: { in: hashes } }, select: { contentHash: true, data: true } })
    : [];
  const applyByHash = new Map<string, Date>();
  for (const s of summaries) {
    const applyBy = parseSummary(s.data)?.applyBy;
    if (applyBy) applyByHash.set(s.contentHash, new Date(`${applyBy}T23:59:59+09:00`));
  }
  const applyBy = new Map<string, Date>();
  for (const c of cards) {
    const d = c.event?.contentHash ? applyByHash.get(c.event.contentHash) : undefined;
    if (d) applyBy.set(c.id, d);
  }

  // 새 이벤트: 최근 7일 안에 처음 보인 진행 중 이벤트
  const newEvents = events.filter((e) => e.firstSeenAt.getTime() > now.getTime() - 7 * 86_400_000);

  const agenda = buildAgenda(cards, now, { applyBy, newEvents });
  const active = cards.filter((c) => cardStatus(c, now) !== "CANCELLED");

  // 지금 받을 수 있는 1차 캐시백 큰 이벤트 (보유 중·재발급 제한 중인 카드사 제외, 카드사별 1개)
  const availability = issuerAvailability(cards, now);
  const top: typeof events = [];
  for (const e of events) {
    if (availability.get(e.issuer)?.available === false) continue;
    if (top.some((t) => t.issuer === e.issuer)) continue;
    top.push(e);
    if (top.length === 5) break;
  }

  const firstName = session.user.name?.split(" ")[0] ?? "";
  const urgent = agenda.filter((a) => a.tone === "urgent").length;

  return (
    <>
      <CrawlWarning />
      {/* 인사 */}
      <header className="flex items-end justify-between pt-6 pb-4">
        <div>
          <p className="text-sm text-neutral-600">{today()}</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">
            {firstName ? `${firstName}님, ` : ""}
            {agenda.length ? (
              <>
                챙길 일 <span className={urgent ? "text-accent" : ""}>{agenda.length}개</span>
              </>
            ) : (
              "오늘은 여유로워요"
            )}
          </h1>
        </div>
        <span className="text-sm font-semibold">
          <span className="text-accent">RE:</span>card
        </span>
      </header>

      {/* 돈 요약 */}
      <section className="rounded-3xl bg-neutral-900 p-5 text-white">
        <p className="text-sm text-neutral-400">누적 순이익</p>
        <p className="mt-1 text-4xl font-semibold tracking-tight">
          {net < 0 ? "−" : net > 0 ? "+" : ""}
          {formatWon(Math.abs(net))}
        </p>
        <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-white/10 pt-4 text-sm">
          <Money label="받은 혜택" value={received} />
          <Money label="받을 예정" value={upcoming} />
          <Money label="낸 연회비" value={fees} />
        </dl>
      </section>

      {/* 바로가기 */}
      <nav className="mt-3 grid grid-cols-2 gap-2">
        <Link href="/cards/new" className="rounded-2xl bg-accent px-4 py-3.5 text-center text-sm font-medium text-white active:opacity-90">
          + 카드 등록
        </Link>
        <Link href="/events?available=1" className="card px-4 py-3.5 text-center text-sm font-medium active:bg-neutral-50">
          받을 수 있는 이벤트
        </Link>
      </nav>

      {/* 내 카드: 옆으로 넘겨 보기 */}
      {active.length > 0 && (
        <section className="mt-8">
          <SectionTitle title="내 카드" href="/cards" />
          <ul className="-mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {active.map((c) => {
              const status = cardStatus(c, now);
              const prog = spendProgress(c, now);
              const ratio = prog.target > 0 ? Math.min(1, prog.spent / prog.target) : 1;
              const dday = daysUntil(c.spendDeadline, now);
              return (
                <li key={c.id} className="w-44 shrink-0 snap-start">
                  <Link href={`/cards/${c.id}`} className="card flex h-full flex-col p-3 active:bg-neutral-50">
                    <div className="flex items-start justify-between">
                      <CardThumb path={images.get(c.id)} />
                      <StatusChip status={status} />
                    </div>
                    <p className="mt-2 text-xs text-neutral-600">{c.issuer}</p>
                    <p className="truncate text-sm font-medium">{c.name}</p>
                    {status === "SPENDING" ? (
                      <div className="mt-auto pt-3">
                        <div className="h-1 overflow-hidden rounded-full bg-neutral-200">
                          <div className="h-full rounded-full bg-neutral-900" style={{ width: `${ratio * 100}%` }} />
                        </div>
                        <p className={`mt-1.5 text-xs ${dday <= 3 ? "font-medium text-accent" : "text-neutral-600"}`}>
                          {formatWon(prog.remaining)} 남음 · D-{Math.max(0, dday)}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-auto pt-3 text-right">
                        <span className="text-xs text-neutral-600">혜택 </span>
                        <span className="text-base font-semibold">{formatWon(c.benefitReceivedAmount ?? c.benefitAmount)}</span>
                      </p>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* 챙길 것 */}
      <section className="mt-8">
        <SectionTitle title="챙길 것" />
        {agenda.length === 0 ? (
          <div className="mt-3 card px-4 py-6 text-center">
            <p className="text-sm text-neutral-700">
              {cards.length === 0 ? "카드를 등록하면 마감일과 할 일을 알려드려요." : "앞으로 2주 안에 챙길 일이 없어요."}
            </p>
            {cards.length === 0 && (
              <Link href="/events" className="mt-3 inline-block text-sm font-medium text-accent">
                이벤트에서 골라 등록하기 →
              </Link>
            )}
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-neutral-200/70 card px-4">
            {agenda.map((item) => (
              <AgendaRow key={item.key} item={item} now={now} />
            ))}
          </ul>
        )}
      </section>

      {/* 지금 받을 수 있는 캐시백: 옆으로 넘겨 보기 */}
      {top.length > 0 && (
        <section className="mt-8">
          <SectionTitle title="지금 받을 수 있는 캐시백" href="/events?available=1" />
          <ul className="-mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {top.map((e) => (
              <li key={e.id} className="w-40 shrink-0 snap-start">
                <Link href={`/events/${e.id}`} className="card flex h-full flex-col p-3 active:bg-neutral-50">
                  <div className="flex justify-center py-1">
                    <CardThumb path={e.imagePath} />
                  </div>
                  <p className="mt-2 text-xs text-neutral-600">
                    {e.issuer}
                    {e.payoutMethod && ` · ${PAYOUT_LABEL[e.payoutMethod]}`}
                  </p>
                  <p className="line-clamp-2 text-sm font-medium leading-snug">{e.cardName}</p>
                  <div className="mt-auto flex items-end justify-between pt-3">
                    <p className="leading-none">
                      <span className="text-[11px] text-neutral-500">1차 </span>
                      <span className="text-lg font-semibold text-accent">{formatWon(e.primaryCashback ?? 0)}</span>
                    </p>
                    {e.endsAt && (
                      <span className={`text-xs ${daysUntil(e.endsAt, now) <= 3 ? "font-medium text-accent" : "text-neutral-500"}`}>
                        ~{formatMonthDay(e.endsAt)}
                      </span>
                    )}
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

function SectionTitle({ title, href }: { title: string; href?: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {href && (
        <Link href={href} className="text-sm text-neutral-600">
          전체 보기
        </Link>
      )}
    </div>
  );
}

function Money({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-neutral-400">{label}</dt>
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
      <Link href={item.href} className="flex items-center gap-3 py-3.5 active:bg-neutral-50">
        <span className={`h-2 w-2 shrink-0 rounded-full ${TONE[item.tone]}`} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{item.text}</p>
          <p className="truncate text-xs text-neutral-600">{item.title}</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
            item.tone === "urgent" ? "bg-accent-soft text-accent" : "bg-neutral-100 text-neutral-700"
          }`}
        >
          {days === null ? "지금" : days <= 0 ? "오늘" : `D-${days}`}
        </span>
      </Link>
    </li>
  );
}
