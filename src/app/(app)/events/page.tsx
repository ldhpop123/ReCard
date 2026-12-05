import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatMonthDay } from "@/lib/format";
import { daysUntil, issuerAvailability, type IssuerAvailability } from "@/lib/card-logic";
import { BenefitChange } from "@/components/benefit-change";

export default function EventsPage({ searchParams }: PageProps<"/events">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <header className="sticky top-0 z-10 bg-white/90 pt-6 pb-3 backdrop-blur">
        <h1 className="text-xl font-semibold tracking-tight">신규 발급 캐시백</h1>
        <p className="mt-1 text-sm text-neutral-500">카드고릴라 캐시백 이벤트 · 혜택 큰 순</p>
      </header>
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-400">불러오는 중…</p>}>
        <EventList searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function EventList({ searchParams }: { searchParams: PageProps<"/events">["searchParams"] }) {
  const session = await requireSession();
  const { issuer, available } = await searchParams;
  const selected = typeof issuer === "string" ? issuer : null;
  const onlyAvailable = available === "1";

  const [events, myCards] = await Promise.all([
    prisma.event.findMany({
      where: { status: "ACTIVE" },
      orderBy: [{ benefitAmount: { sort: "desc", nulls: "last" } }, { sortOrder: "asc" }],
    }),
    prisma.card.findMany({ where: { userId: session.user.id }, include: { spends: true } }),
  ]);
  // 내 카드로 본 카드사별 신규 혜택 가능 여부. 카드가 없는 카드사는 항상 가능.
  const now = new Date();
  const availability = issuerAvailability(myCards, now);
  const canGet = (name: string) => availability.get(name)?.available ?? true;

  const issuers = [...new Set(events.map((e) => e.issuer))];
  const shown = events
    .filter((e) => !selected || e.issuer === selected)
    .filter((e) => !onlyAvailable || canGet(e.issuer));
  const query = (next: { issuer?: string | null; available?: boolean }) => {
    const q = new URLSearchParams();
    const i = next.issuer === undefined ? selected : next.issuer;
    const a = next.available === undefined ? onlyAvailable : next.available;
    if (i) q.set("issuer", i);
    if (a) q.set("available", "1");
    return q.size ? `/events?${q}` : "/events";
  };
  const lastSeen = events.reduce<Date | null>(
    (max, e) => (!max || e.lastSeenAt > max ? e.lastSeenAt : max),
    null,
  );

  if (events.length === 0) {
    return <p className="py-10 text-center text-sm text-neutral-400">아직 수집된 이벤트가 없습니다.</p>;
  }

  return (
    <>
      <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 py-2">
        <IssuerChip href={query({ issuer: null })} label="전체" active={!selected} count={events.length} />
        {issuers.map((name) => (
          <IssuerChip
            key={name}
            href={query({ issuer: name })}
            label={name}
            active={selected === name}
            count={events.filter((e) => e.issuer === name).length}
            dim={!canGet(name)}
          />
        ))}
      </nav>
      <Link
        href={query({ available: !onlyAvailable })}
        className="mt-1 inline-flex items-center gap-2 text-sm text-neutral-600"
      >
        <span
          className={`flex h-4 w-4 items-center justify-center rounded border text-[10px] ${
            onlyAvailable ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300"
          }`}
        >
          {onlyAvailable && "✓"}
        </span>
        지금 받을 수 있는 것만
      </Link>
      {shown.length === 0 && (
        <p className="py-10 text-center text-sm text-neutral-400">조건에 맞는 이벤트가 없습니다.</p>
      )}

      <ul className="mt-2 divide-y divide-neutral-100">
        {shown.map((e) => (
          <li key={e.id}>
            <Link
              href={`/events/${e.id}`}
              className={`flex items-center gap-4 py-4 active:bg-neutral-50 ${canGet(e.issuer) ? "" : "opacity-40"}`}
            >
              <CardImage path={e.imagePath} alt={e.cardName} />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-neutral-500">
                  {e.issuer}
                  <BlockedNote info={availability.get(e.issuer)} now={now} />
                </p>
                <p className="truncate font-medium">{e.cardName}</p>
                {e.conditionText && (
                  <p className="mt-0.5 truncate text-sm text-neutral-500">{e.conditionText}</p>
                )}
              </div>
              <div className="shrink-0 text-right">
                <p className="font-semibold">{e.promoText ?? "-"}</p>
                <div className="mt-1 flex items-center justify-end gap-1.5">
                  <BenefitChange current={e.benefitAmount} previous={e.prevBenefitAmount} />
                  {e.endsAt && (
                    <span className="text-xs text-neutral-400">~{formatMonthDay(e.endsAt)}</span>
                  )}
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {lastSeen && (
        <p className="mt-6 text-center text-xs text-neutral-400">
          마지막 수집 {lastSeen.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · 출처 카드고릴라
        </p>
      )}
    </>
  );
}

// 재발급 제한 중인 카드사: "보유 중" 또는 "D-20 후 가능"
function BlockedNote({ info, now }: { info: IssuerAvailability | undefined; now: Date }) {
  if (!info || info.available) return null;
  const days = daysUntil(info.availableAt, now);
  return <span className="ml-1.5 text-neutral-400">· {info.holding ? "보유 중" : `D-${days} 후 가능`}</span>;
}

function IssuerChip({
  href,
  label,
  active,
  count,
  dim = false,
}: {
  href: string;
  label: string;
  active: boolean;
  count: number;
  dim?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm ${
        active ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-700"
      } ${dim && !active ? "opacity-50" : ""}`}
    >
      {label} <span className={active ? "text-neutral-300" : "text-neutral-400"}>{count}</span>
    </Link>
  );
}

function CardImage({ path, alt }: { path: string | null; alt: string }) {
  if (!path) {
    return <div className="h-16 w-11 shrink-0 rounded-md border border-neutral-200 bg-neutral-50" />;
  }
  // 카드 이미지는 가로형·세로형이 섞여 있어서 틀 안에 맞춰 넣는다.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/card-images/${path}`}
      alt={alt}
      className="h-16 w-16 shrink-0 object-contain"
      loading="lazy"
    />
  );
}
