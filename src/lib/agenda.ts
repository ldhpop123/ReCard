// 홈 화면 "챙길 것": 기획안의 알림 정책과 같은 시점을 목록으로 보여준다.
import {
  cardStatus,
  daysUntil,
  issuerAvailability,
  retentionEndsAt,
  spendProgress,
  type CardInput,
} from "@/lib/card-logic";
import { parseChecklist } from "@/lib/checklist";
import { formatWon } from "@/lib/format";

export type AgendaItem = {
  key: string;
  href: string;
  title: string; // 카드명 또는 카드사
  text: string; // 할 일
  due: Date | null; // 기한 (없으면 지금 할 일)
  tone: "urgent" | "normal" | "good";
};

const WINDOW_DAYS = 14; // 앞으로 2주 안의 일만 보여준다
const PAYOUT_GRACE_DAYS = 45; // 실적 마감 후 이만큼 지나도 혜택이 없으면 입금 확인

type AgendaCard = CardInput & { id: string; name: string; checklist: unknown };

export function buildAgenda(cards: AgendaCard[], now = new Date()): AgendaItem[] {
  const items: AgendaItem[] = [];

  for (const card of cards) {
    const status = cardStatus(card, now);
    const href = `/cards/${card.id}`;
    if (status === "CANCELLED") continue;

    // 실적 마감 (D-14 안)
    if (status === "SPENDING") {
      const days = daysUntil(card.spendDeadline, now);
      if (days <= WINDOW_DAYS) {
        const { remaining } = spendProgress(card, now);
        items.push({
          key: `${card.id}-spend`,
          href,
          title: card.name,
          text: `실적 ${formatWon(remaining)} 더 쓰기`,
          due: card.spendDeadline,
          tone: days <= 3 ? "urgent" : "normal",
        });
      }
    }

    // 혜택 입금 확인: 예상 혜택 제공일 + 7일(없으면 실적 마감 후 45일)이 지나도 "혜택 받음"이 아님
    if (status === "WAITING" || status === "FAILED") {
      const checkAt = card.expectedPayoutAt
        ? new Date(card.expectedPayoutAt.getTime() + 7 * 86_400_000)
        : new Date(card.spendDeadline.getTime() + PAYOUT_GRACE_DAYS * 86_400_000);
      if (status === "WAITING" && checkAt <= now) {
        items.push({ key: `${card.id}-payout`, href, title: card.name, text: "혜택 입금됐는지 확인", due: null, tone: "urgent" });
      }
    }

    // 해지 가능: 유지 조건 종료 (D-14 안이거나 이미 지남)
    const retentionEnd = retentionEndsAt(card);
    if (card.benefitReceivedAt && daysUntil(retentionEnd, now) <= WINDOW_DAYS) {
      items.push({
        key: `${card.id}-cancel`,
        href,
        title: card.name,
        text: retentionEnd <= now ? "해지 가능 · 다음 연회비 전에 정리" : "유지 조건 끝나면 해지 가능",
        due: retentionEnd <= now ? null : retentionEnd,
        tone: "good",
      });
    }

    // 수령 체크리스트 남은 항목 (혜택 받기 전 카드)
    if (!card.benefitReceivedAt && status !== "FAILED") {
      const left = parseChecklist(card.checklist).filter((i) => !i.done && i.label !== "혜택 입금 확인");
      if (left.length > 0) {
        items.push({
          key: `${card.id}-checklist`,
          href,
          title: card.name,
          text: left.length === 1 ? left[0].label : `${left[0].label} 외 ${left.length - 1}개 확인`,
          due: null,
          tone: "normal",
        });
      }
    }
  }

  // 재발급 제한 해제: 카드사가 곧(또는 막) 신규 혜택 가능
  for (const [issuer, info] of issuerAvailability(cards, now)) {
    if (info.holding) continue;
    const days = daysUntil(info.availableAt, now);
    if (days <= WINDOW_DAYS && days >= -7) {
      items.push({
        key: `issuer-${issuer}`,
        href: `/events?issuer=${encodeURIComponent(issuer)}`,
        title: issuer,
        text: days <= 0 ? "신규 혜택 다시 받을 수 있음" : "재발급 제한 곧 해제",
        due: days <= 0 ? null : info.availableAt,
        tone: "good",
      });
    }
  }

  // 지금 할 일 먼저, 그다음 기한 가까운 순
  return items.sort((a, b) => (a.due?.getTime() ?? 0) - (b.due?.getTime() ?? 0));
}
