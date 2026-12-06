import Link from "next/link";
import {
  addMonths,
  daysUntil,
  reissueAvailableAt,
  retentionEndsAt,
  retentionStartsAt,
  type CardInput,
} from "@/lib/card-logic";
import { CardThumb } from "@/components/card-thumb";

type TimelineCard = CardInput & { id: string; name: string };

const DAY = 86_400_000;

// 카드 한 장의 구간: 실적 → 혜택 대기 → 유지 → 재발급 제한
function segments(c: TimelineCard) {
  const payoutAt = c.benefitReceivedAt ?? c.expectedPayoutAt ?? c.spendDeadline;
  const retentionStart = retentionStartsAt(c);
  const retentionEnd = retentionEndsAt(c);
  const blockStart = c.cancelledAt ?? retentionEnd;
  const reissueAt = reissueAvailableAt(c);
  return [
    { key: "spend", from: c.issuedAt, to: c.spendDeadline },
    { key: "wait", from: c.spendDeadline, to: payoutAt },
    { key: "keep", from: retentionStart, to: c.cancelledAt && c.cancelledAt < retentionEnd ? c.cancelledAt : retentionEnd },
    { key: "block", from: blockStart, to: reissueAt },
  ] as const;
}

const SEGMENT_STYLE: Record<string, string> = {
  spend: "bg-neutral-900",
  wait: "bg-neutral-500",
  keep: "bg-neutral-300",
  block: "bg-[repeating-linear-gradient(135deg,var(--color-neutral-300)_0_3px,transparent_3px_6px)]",
};

const LEGEND = [
  { key: "spend", label: "실적" },
  { key: "wait", label: "혜택 대기" },
  { key: "keep", label: "유지" },
  { key: "block", label: "재발급 제한" },
];

// 이 카드의 날짜들 (다가오는 일정 목록용)
function milestones(c: TimelineCard) {
  const list = [
    { label: "실적 마감", date: c.spendDeadline },
    c.benefitReceivedAt
      ? { label: "혜택 받음", date: c.benefitReceivedAt }
      : c.expectedPayoutAt
        ? { label: "혜택 예정", date: c.expectedPayoutAt }
        : null,
    c.cancelledAt ? null : { label: "해지 가능", date: retentionEndsAt(c) },
    { label: "재발급 가능", date: reissueAvailableAt(c) },
  ];
  return list.filter((m): m is { label: string; date: Date } => !!m);
}

function kstMonthLabel(d: Date) {
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long" }).format(d);
}

function kstMonthDay(d: Date) {
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }).format(d);
}

// part: "bars" = 카드별 기간 막대, "upcoming" = 다가오는 일정. 내 카드 화면에서 따로 배치한다.
export function CardTimeline({
  cards,
  images,
  now,
  part,
}: {
  cards: TimelineCard[];
  images: Map<string, string>;
  now: Date;
  part: "bars" | "upcoming";
}) {
  // 재발급 가능일이 지난 지 한 달 넘은 카드는 빼서 화면을 가볍게
  const shown = cards.filter((c) => reissueAvailableAt(c).getTime() > now.getTime() - 30 * DAY);
  if (shown.length === 0) return null;

  // 가로축: 가장 이른 발급월 1일 ~ 가장 늦은 재발급 가능일 (최대 24개월)
  const startRaw = new Date(Math.min(...shown.map((c) => c.issuedAt.getTime())));
  const start = new Date(Date.UTC(startRaw.getUTCFullYear(), startRaw.getUTCMonth(), 1));
  const endRaw = new Date(Math.max(...shown.map((c) => reissueAvailableAt(c).getTime())));
  const end = new Date(Math.min(endRaw.getTime(), addMonths(start, 24).getTime()));
  const span = Math.max(end.getTime() - start.getTime(), DAY);
  const pct = (d: Date) => Math.min(100, Math.max(0, ((d.getTime() - start.getTime()) / span) * 100));

  // 눈금: 많아야 4~5개가 되도록 3·6·12개월 간격 중 고른다 (글자가 겹치지 않게)
  const months = Math.ceil(span / (30 * DAY));
  const step = months <= 12 ? 3 : months <= 24 ? 6 : 12;
  const ticks: Date[] = [];
  for (let d = new Date(start); d <= end; d = addMonths(d, step)) ticks.push(new Date(d));
  const todayPct = pct(now);

  // 다가오는 일정: 오늘 이후 날짜를 월별로
  const upcoming = shown
    .flatMap((c) => milestones(c).map((m) => ({ ...m, card: c })))
    .filter((m) => m.date > now)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const byMonth = new Map<string, typeof upcoming>();
  for (const m of upcoming) {
    const key = kstMonthLabel(m.date);
    byMonth.set(key, [...(byMonth.get(key) ?? []), m]);
  }

  if (part === "bars")
    return (
      <section className="mt-4 card p-4">
        <h2 className="mb-2 text-base font-semibold">타임라인</h2>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-600">
          {LEGEND.map((l) => (
            <span key={l.key} className="flex items-center gap-1">
              <span className={`h-2 w-3 rounded-sm ${SEGMENT_STYLE[l.key]}`} />
              {l.label}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="h-3 w-px bg-accent" />
            오늘
          </span>
        </div>

        <div className="mt-3 grid grid-cols-[5.5rem_1fr] items-center gap-x-2 gap-y-2.5">
          {/* 눈금 */}
          <span />
          <div className="relative h-4 text-[10px] text-neutral-500">
            {ticks.map((t) => (
              <span key={t.toISOString()} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${pct(t)}%` }}>
                {String(t.getUTCFullYear()).slice(2)}.{t.getUTCMonth() + 1}
              </span>
            ))}
          </div>

          {shown.map((c) => (
            <Row key={c.id} card={c} pct={pct} todayPct={todayPct} />
          ))}
        </div>
      </section>
    );

  return (
      <section className="mt-6">
        <h2 className="px-1 text-base font-semibold">다가오는 일정</h2>
        {byMonth.size === 0 ? (
          <p className="mt-2 card py-8 text-center text-sm text-neutral-600">다가오는 일정이 없습니다.</p>
        ) : (
          [...byMonth].map(([month, items]) => (
            <div key={month} className="mt-3">
              <p className="px-1 text-xs font-medium text-neutral-600">{month}</p>
              <ul className="mt-1.5 divide-y divide-neutral-200/70 card px-4">
                {items.map((m) => {
                  const d = daysUntil(m.date, now);
                  return (
                    <li key={`${m.card.id}-${m.label}`}>
                      <Link href={`/cards/${m.card.id}`} className="flex items-center gap-3 py-2.5 active:bg-neutral-50">
                        <CardThumb path={images.get(m.card.id)} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{m.label}</p>
                          <p className="truncate text-xs text-neutral-600">{m.card.name}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm">{kstMonthDay(m.date)}</p>
                          <p className={`text-xs ${d <= 3 ? "font-medium text-accent" : "text-neutral-500"}`}>D-{d}</p>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </section>
  );
}

function Row({ card, pct, todayPct }: { card: TimelineCard; pct: (d: Date) => number; todayPct: number }) {
  return (
    <>
      <Link href={`/cards/${card.id}`} className="truncate text-xs text-neutral-800">
        {card.name}
      </Link>
      <Link href={`/cards/${card.id}`} className="relative block h-3 rounded-full bg-neutral-100">
        {segments(card).map((s) => {
          const left = pct(s.from);
          const width = Math.max(0, pct(s.to) - left);
          if (width <= 0) return null;
          return (
            <span
              key={s.key}
              className={`absolute top-0 h-3 first:rounded-l-full ${SEGMENT_STYLE[s.key]}`}
              style={{ left: `${left}%`, width: `${width}%` }}
            />
          );
        })}
        {/* 오늘 */}
        <span className="absolute -top-1 h-5 w-px bg-accent" style={{ left: `${todayPct}%` }} />
      </Link>
    </>
  );
}
