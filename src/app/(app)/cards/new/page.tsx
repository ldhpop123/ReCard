import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { parseMonths, parsePayoutDate, parseSpendTarget, toDateInput } from "@/lib/issuers";
import { addMonths } from "@/lib/card-logic";
import { parseSummary } from "@/lib/summary-schema";
import { createCard } from "../actions";
import { CardForm, type CardFormValues } from "../card-form";

export default function NewCardPage({ searchParams }: PageProps<"/cards/new">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <header className="pt-6 pb-4">
        <Link href="/cards" className="text-sm text-neutral-500">
          ← 내 카드
        </Link>
        <h1 className="mt-3 text-xl font-semibold tracking-tight">카드 등록</h1>
      </header>
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-400">불러오는 중…</p>}>
        <NewCardForm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NewCardForm({ searchParams }: { searchParams: PageProps<"/cards/new">["searchParams"] }) {
  await requireSession();
  const { event: eventId } = await searchParams;
  const event =
    typeof eventId === "string" ? await prisma.event.findUnique({ where: { id: eventId } }) : null;

  // LLM 정리가 있으면 실적 기간·금액·유지 개월·재발급 제한을 그걸로 채운다. 연회비는 카드 정보에서.
  const [summaryRow, info] = event
    ? await Promise.all([
        prisma.eventSummary.findUnique({ where: { contentHash: event.contentHash } }),
        event.cardKey ? prisma.cardInfo.findUnique({ where: { cardKey: event.cardKey } }) : null,
      ])
    : [null, null];
  const summary = parseSummary(summaryRow?.data);
  const p = summary?.primary;

  const today = new Date();
  const values: CardFormValues = {
    issuer: event?.issuer ?? "",
    name: event?.cardName ?? "",
    issuedAt: toDateInput(today),
    // 받을 혜택은 1차 캐시백 기준 ("최대 N만원"은 추가 이벤트까지 더한 금액)
    benefitAmount: p?.cashbackWon ?? event?.primaryCashback ?? event?.benefitAmount ?? "",
    annualFee: info?.annualFee ?? event?.annualFee ?? "",
    spendTargetType: p?.spendType === "월별" ? "MONTHLY" : "CUMULATIVE",
    spendTarget: p?.spendWon ?? parseSpendTarget(event?.conditionText ?? null) ?? "",
    // 실적 기간 끝 → 이벤트 종료일 → 발급일 + 1개월
    spendDeadline: p?.spendEnd ?? toDateInput(event?.endsAt ?? addMonths(today, 1)),
    // 혜택 제공일: 정리의 "언제 받나" → 수집기가 읽은 혜택 제공일 문구. 날짜로 못 읽으면 비워 둔다.
    expectedPayoutAt: parsePayoutDate(summary?.payout.when) ?? parsePayoutDate(event?.payoutText) ?? "",
    // 유지 조건: 정리의 유지 개월 → 환수 문장의 개월 → 12개월
    retentionMonths: summary?.keepMonths ?? parseMonths(summary?.clawback) ?? 12,
    // 재발급 제한: 신규 기준("최근 6개월 … 이력 없음")의 개월 → 6개월
    reissueBlockMonths: parseMonths(summary?.newCustomerRule) ?? 6,
    memo: event?.conditionText ? `${event.conditionText}` : "",
    eventId: event?.id,
  };

  return (
    <>
      {event && (
        <p className="mb-5 rounded-lg bg-neutral-50 px-3 py-2.5 text-sm text-neutral-600">
          <b className="font-medium text-neutral-900">{event.cardName}</b> 이벤트로 미리 채웠습니다
          {summary ? " (AI 정리 기준)" : ""}. 실적 마감일과 유지 조건은 원문을 보고 확인하세요.
          {info?.annualFeeText && <span className="mt-1 block text-neutral-500">연회비: {info.annualFeeText}</span>}
        </p>
      )}
      <CardForm action={createCard} values={values} submitLabel="등록" />
    </>
  );
}
