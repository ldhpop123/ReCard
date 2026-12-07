import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { formatWon } from "@/lib/format";
import { cardStatus, daysUntil, issuerAvailability } from "@/lib/card-logic";
import { ISSUERS, isExcludedIssuer, reissueRuleFor } from "@/lib/issuers";

export default function IssuersPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <header className="pt-6 pb-3">
        <h1 className="text-xl font-semibold tracking-tight">카드사 현황</h1>
        <p className="mt-1 text-sm text-neutral-600">카드사마다 지금 신규 혜택을 받을 수 있는지</p>
      </header>
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-500">불러오는 중…</p>}>
        <IssuerList />
      </Suspense>
    </main>
  );
}

function fmtDate(d: Date) {
  return d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
}

async function IssuerList() {
  const session = await requireSession();
  const now = new Date();
  const [cards, issuers, best] = await Promise.all([
    prisma.card.findMany({ where: { userId: session.user.id }, include: { spends: true } }),
    prisma.issuer.findMany({ orderBy: { sortOrder: "asc" } }),
    // 카드사별 진행 중 이벤트의 가장 큰 1차 캐시백
    prisma.event.groupBy({
      by: ["issuer"],
      where: { source: "cardgorilla", status: "ACTIVE" },
      _max: { primaryCashback: true },
      _count: true,
    }),
  ]);
  const availability = issuerAvailability(cards, now);
  const bestBy = new Map(best.map((b) => [b.issuer, b]));
  const logoBy = new Map(issuers.map((i) => [i.name, i.logoPath]));

  // 이벤트가 있는 카드사 → 내 카드가 있는 카드사 → 나머지 순
  const names = [...new Set([...issuers.map((i) => i.name), ...cards.map((c) => c.issuer), ...ISSUERS])].filter(
    (n) => !isExcludedIssuer(n),
  );

  const rows = names.map((name) => {
    const info = availability.get(name);
    const mine = cards.filter((c) => c.issuer === name);
    const holding = mine.filter((c) => cardStatus(c, now) !== "CANCELLED");
    const state: "available" | "holding" | "blocked" = !info || info.available ? "available" : info.holding ? "holding" : "blocked";
    return { name, info, mine, holding, state, best: bestBy.get(name), rule: reissueRuleFor(name) };
  });

  return (
    <ul className="divide-y divide-neutral-200/70 card px-4">
      {rows.map((r) => (
        <li key={r.name}>
          <Link
            href={r.best ? `/events?issuer=${encodeURIComponent(r.name)}` : "/issuers"}
            className="flex items-center gap-3 py-3.5 active:bg-neutral-50"
          >
            {logoBy.get(r.name) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/card-images/${logoBy.get(r.name)}`} alt="" className="h-11 w-11 shrink-0 rounded-md object-contain" />
            ) : (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs text-neutral-600">
                {r.name.slice(0, 1)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{r.name}</p>
              <p className="truncate text-xs text-neutral-600">
                <span className="mr-1 rounded bg-neutral-100 px-1 py-px text-[10px] text-neutral-700">
                  {r.rule.basis === "USAGE" ? "이용 기준" : "탈회 기준"}
                </span>
                {r.state === "available" && (r.mine.length ? "지금 신규 가능" : "보유 이력 없음")}
                {r.state === "holding" &&
                  `보유 중 · 탈회하면 ${r.info ? fmtDate(r.info.availableAt) : ""}쯤 가능`}
                {r.state === "blocked" &&
                  r.info &&
                  (r.rule.basis === "USAGE" && r.holding.length
                    ? `안 쓰고 유지하면 ${fmtDate(r.info.availableAt)}부터 가능`
                    : `${fmtDate(r.info.availableAt)}부터 가능`)}
                {r.best && <span> · 이벤트 {r.best._count}개, 1차 최대 {formatWon(r.best._max.primaryCashback ?? 0)}</span>}
              </p>
            </div>
            <StateBadge state={r.state} days={r.info ? daysUntil(r.info.availableAt, now) : 0} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function StateBadge({ state, days }: { state: "available" | "holding" | "blocked"; days: number }) {
  if (state === "available") return <span className="rounded-full bg-neutral-900 px-2.5 py-0.5 text-xs font-medium text-white">가능</span>;
  if (state === "holding") return <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-500">보유 중</span>;
  return <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-600">D-{Math.max(0, days)}</span>;
}
