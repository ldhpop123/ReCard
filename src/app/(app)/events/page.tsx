import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatMonthDay, formatWon } from "@/lib/format";
import { daysUntil, issuerAvailability, type IssuerAvailability } from "@/lib/card-logic";
import { isPayoutKey, PAYOUT_KEYS, PAYOUT_LABEL, type PayoutMethodKey } from "@/lib/payout";
import { BenefitChange, NewBadge } from "@/components/benefit-change";

export default function EventsPage({ searchParams }: PageProps<"/events">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <header className="pt-6 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">이벤트</h1>
        <p className="mt-0.5 text-sm text-neutral-600">신규 발급 캐시백 · 1차 캐시백 큰 순</p>
      </header>
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-500">불러오는 중…</p>}>
        <EventList searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

type Filters = { issuer: string | null; payout: PayoutMethodKey | null; available: boolean };

function href(f: Filters) {
  const q = new URLSearchParams();
  if (f.issuer) q.set("issuer", f.issuer);
  if (f.payout) q.set("payout", f.payout);
  if (f.available) q.set("available", "1");
  return q.size ? `/events?${q}` : "/events";
}

async function EventList({ searchParams }: { searchParams: PageProps<"/events">["searchParams"] }) {
  const session = await requireSession();
  const sp = await searchParams;
  const f: Filters = {
    issuer: typeof sp.issuer === "string" ? sp.issuer : null,
    payout: isPayoutKey(sp.payout) ? sp.payout : null,
    available: sp.available === "1",
  };

  const [events, issuers, myCards] = await Promise.all([
    prisma.event.findMany({
      where: { source: "cardgorilla", status: "ACTIVE" },
      orderBy: [
        { primaryCashback: { sort: "desc", nulls: "last" } },
        { benefitAmount: { sort: "desc", nulls: "last" } },
        { sortOrder: "asc" },
      ],
    }),
    prisma.issuer.findMany({ where: { hasLive: true }, orderBy: { sortOrder: "asc" } }),
    prisma.card.findMany({ where: { userId: session.user.id }, include: { spends: true } }),
  ]);

  // 같은 카드의 가장 최근 지난 이벤트 1차 캐시백. "10월 대비 ▲2만원"처럼 비교한 달을 함께 보여준다.
  const cardKeys = events.map((e) => e.cardKey).filter((k): k is string => !!k);
  const past = await prisma.event.findMany({
    where: { source: "cardgorilla-past", cardKey: { in: cardKeys } },
    select: { cardKey: true, month: true, primaryCashback: true },
    orderBy: { month: "desc" },
  });
  const lastPast = new Map<string, { month: string | null; amount: number | null }>();
  for (const p of past) {
    if (p.cardKey && !lastPast.has(p.cardKey)) lastPast.set(p.cardKey, { month: p.month, amount: p.primaryCashback });
  }

  // 내 카드로 본 카드사별 신규 혜택 가능 여부. 카드가 없는 카드사는 항상 가능.
  const now = new Date();
  const availability = issuerAvailability(myCards, now);
  const canGet = (name: string) => availability.get(name)?.available ?? true;

  const shown = events
    .filter((e) => !f.issuer || e.issuer === f.issuer)
    .filter((e) => !f.payout || e.payoutMethod === f.payout)
    .filter((e) => !f.available || canGet(e.issuer));

  if (events.length === 0) {
    return <p className="py-10 text-center text-sm text-neutral-500">아직 수집된 이벤트가 없습니다.</p>;
  }

  const best = shown.find((e) => e.primaryCashback !== null);
  const availableCount = events.filter((e) => canGet(e.issuer)).length;

  return (
    <>
      {/* 요약: 어두운 카드 */}
      <section className="rounded-3xl bg-neutral-900 p-5 text-white">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-neutral-400">{f.issuer ?? "전체"} 최고 1차 캐시백</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight text-accent-light">
              {best?.primaryCashback != null ? formatWon(best.primaryCashback) : "-"}
            </p>
            {best && <p className="mt-1 truncate text-xs text-neutral-400">{best.cardName}</p>}
          </div>
          <dl className="shrink-0 text-right text-sm">
            <dt className="text-xs text-neutral-400">이벤트</dt>
            <dd className="font-medium">{events.length}개</dd>
            <dt className="mt-1.5 text-xs text-neutral-400">받을 수 있는</dt>
            <dd className="font-medium">{availableCount}개</dd>
          </dl>
        </div>
      </section>

      {/* 카드사 로고 버튼. 다시 누르면 선택이 풀린다. */}
      <nav className="mt-4 grid grid-cols-4 gap-2">
        {issuers.map((i) => {
          const active = f.issuer === i.name;
          return (
            <Link
              key={i.id}
              href={href({ ...f, issuer: active ? null : i.name })}
              className={`flex flex-col items-center gap-2 rounded-2xl px-1 py-3.5 ${
                active ? "bg-neutral-900 text-white" : "card text-neutral-800"
              } ${canGet(i.name) ? "" : "opacity-40"}`}
            >
              <span className={`flex h-12 w-12 items-center justify-center rounded-full ${active ? "bg-white" : "bg-neutral-100"}`}>
                {i.logoPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/card-images/${i.logoPath}`} alt="" className="h-9 w-9 object-contain" />
                ) : null}
              </span>
              <span className="w-full truncate text-center text-xs font-medium">{i.name.replace(/카드$/, "")}</span>
            </Link>
          );
        })}
      </nav>

      {/* 지급 방식 + 받을 수 있는 것만 */}
      <div className="-mx-4 mt-3 flex items-center gap-2 overflow-x-auto px-4">
        <Chip href={href({ ...f, payout: null })} active={!f.payout} label="전체" />
        {PAYOUT_KEYS.map((k) => (
          <Chip key={k} href={href({ ...f, payout: f.payout === k ? null : k })} active={f.payout === k} label={PAYOUT_LABEL[k]} />
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <p className="text-sm text-neutral-700">
          <b className="font-semibold">{shown.length}</b>개
        </p>
        <Link href={href({ ...f, available: !f.available })} className="flex items-center gap-2 text-sm text-neutral-700">
          받을 수 있는 것만
          {/* 스위치 */}
          <span className={`relative h-5 w-9 rounded-full transition-colors ${f.available ? "bg-neutral-900" : "bg-neutral-300"}`}>
            <span
              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${f.available ? "left-[18px]" : "left-0.5"}`}
            />
          </span>
        </Link>
      </div>

      {shown.length === 0 && (
        <p className="mt-3 card py-10 text-center text-sm text-neutral-600">조건에 맞는 이벤트가 없습니다.</p>
      )}

      {/* 이벤트 하나 = 카드 하나 */}
      <ul className="mt-3 space-y-2">
        {shown.map((e) => {
          const prev = e.cardKey ? lastPast.get(e.cardKey) : undefined;
          const dday = e.endsAt ? daysUntil(e.endsAt, now) : null;
          return (
            <li key={e.id}>
              <Link
                href={`/events/${e.id}`}
                className={`card flex items-center gap-3 p-3 active:bg-neutral-50 ${canGet(e.issuer) ? "" : "opacity-40"}`}
              >
                <div className="flex shrink-0 items-center justify-center rounded-xl bg-neutral-100 p-1">
                  <CardImage path={e.imagePath} alt={e.cardName} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1 text-xs text-neutral-600">
                    <span>{e.issuer}</span>
                    {e.payoutMethod && (
                      <span className="rounded-full bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-700">
                        {PAYOUT_LABEL[e.payoutMethod]}
                      </span>
                    )}
                    <BlockedNote info={availability.get(e.issuer)} now={now} />
                  </div>
                  <p className="mt-0.5 truncate font-medium">{e.cardName}</p>
                  {e.conditionText && <p className="truncate text-xs text-neutral-600">{e.conditionText}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[11px] text-neutral-500">1차</p>
                  <p className="text-lg font-semibold leading-tight text-accent">
                    {e.primaryCashback !== null ? formatWon(e.primaryCashback) : "-"}
                  </p>
                  <div className="mt-1 flex items-center justify-end gap-1">
                    {/* 같은 카드의 가장 최근 지난 이벤트 대비. 지난 이벤트에 없던 카드는 "신규" */}
                    {prev ? (
                      <BenefitChange current={e.primaryCashback} previous={prev.amount} label={monthLabel(prev.month)} />
                    ) : (
                      e.cardKey && <NewBadge />
                    )}
                  </div>
                  {dday !== null && dday >= 0 && (
                    <p className={`mt-1 text-[11px] ${dday <= 3 ? "font-medium text-accent" : "text-neutral-500"}`}>
                      ~{e.endsAt && formatMonthDay(e.endsAt)} · D-{dday}
                    </p>
                  )}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      <LastSeen events={events} />
    </>
  );
}

// "2026-10" → "10월"
function monthLabel(month: string | null) {
  return month ? `${Number(month.slice(5))}월` : "이전";
}

function LastSeen({ events }: { events: { lastSeenAt: Date }[] }) {
  const last = events.reduce<Date | null>((max, e) => (!max || e.lastSeenAt > max ? e.lastSeenAt : max), null);
  if (!last) return null;
  return (
    <p className="mt-6 text-center text-xs text-neutral-500">
      마지막 수집 {last.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · 출처 카드고릴라
    </p>
  );
}

// 재발급 제한 중인 카드사: "보유 중" 또는 "D-20 후 가능"
function BlockedNote({ info, now }: { info: IssuerAvailability | undefined; now: Date }) {
  if (!info || info.available) return null;
  return <span className="ml-1.5 text-neutral-500">· {info.holding ? "보유 중" : `D-${daysUntil(info.availableAt, now)} 후 가능`}</span>;
}

function Chip({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm ${
        active ? "border-neutral-900 bg-neutral-900 text-white" : "border-transparent bg-white text-neutral-700"
      }`}
    >
      {label}
    </Link>
  );
}

function CardImage({ path, alt }: { path: string | null; alt: string }) {
  if (!path) {
    return <div className="h-16 w-11 shrink-0 rounded-md bg-neutral-100" />;
  }
  // 카드 이미지는 가로형·세로형이 섞여 있어서 틀 안에 맞춰 넣는다.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/card-images/${path}`} alt={alt} className="h-16 w-16 shrink-0 object-contain" loading="lazy" />
  );
}
