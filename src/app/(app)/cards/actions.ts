"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { fromDateInput } from "@/lib/issuers";
import { defaultChecklist, parseChecklist } from "@/lib/checklist";
import { parseSummary } from "@/lib/summary-schema";

// Server Action은 직접 POST로도 부를 수 있으므로, 처리마다 로그인과 카드 주인을 확인한다.
async function userId(): Promise<string> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("로그인이 필요합니다");
  return session.user.id;
}

async function ownCard(cardId: string) {
  z.string().max(50).parse(cardId);
  const uid = await userId();
  const card = await prisma.card.findFirst({ where: { id: cardId, userId: uid }, select: { id: true } });
  if (!card) throw new Error("카드를 찾을 수 없습니다");
  return card;
}

const won = z.coerce.number().int().min(0).max(100_000_000);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const cardSchema = z.object({
  issuer: z.string().min(1).max(30),
  name: z.string().trim().min(1).max(100),
  issuedAt: date,
  benefitAmount: won,
  annualFee: won,
  spendTargetType: z.enum(["CUMULATIVE", "MONTHLY"]),
  spendTarget: won,
  spendDeadline: date,
  expectedPayoutAt: date.optional(),
  retentionMonths: z.coerce.number().int().min(0).max(60),
  reissueBlockMonths: z.coerce.number().int().min(0).max(60),
  memo: z.string().max(5000).optional(),
  eventId: z.string().max(50).optional(),
});

function parseCard(formData: FormData) {
  const raw = Object.fromEntries(formData);
  const v = cardSchema.parse({
    ...raw,
    memo: raw.memo || undefined,
    eventId: raw.eventId || undefined,
    expectedPayoutAt: raw.expectedPayoutAt || undefined,
  });
  return {
    issuer: v.issuer,
    name: v.name,
    issuedAt: fromDateInput(v.issuedAt),
    benefitAmount: v.benefitAmount,
    annualFee: v.annualFee,
    spendTargetType: v.spendTargetType,
    spendTarget: v.spendTarget,
    spendDeadline: fromDateInput(v.spendDeadline, true),
    expectedPayoutAt: v.expectedPayoutAt ? fromDateInput(v.expectedPayoutAt) : null,
    retentionMonths: v.retentionMonths,
    reissueBlockMonths: v.reissueBlockMonths,
    memo: v.memo ?? null,
    eventId: v.eventId ?? null,
  };
}

export async function createCard(formData: FormData) {
  const uid = await userId();
  const data = parseCard(formData);
  const event = data.eventId
    ? await prisma.event.findUnique({
        where: { id: data.eventId },
        select: { id: true, rawText: true, contentHash: true },
      })
    : null;
  if (!event) data.eventId = null;
  // 수령 유의사항 체크리스트: LLM 정리의 "꼭 할 일"이 있으면 그걸, 없으면 원문 키워드로 만든다.
  const summary = event
    ? parseSummary((await prisma.eventSummary.findUnique({ where: { contentHash: event.contentHash } }))?.data)
    : null;
  const checklist = summary?.requirements.length
    ? [...new Set([...summary.requirements.map((r) => r.slice(0, 100)), "실적 제외 항목 확인 (상품권·세금·해외결제 등)", "혜택 입금 확인"])]
        .slice(0, 30)
        .map((label) => ({ label, done: false }))
    : defaultChecklist(event?.rawText);
  const card = await prisma.card.create({ data: { ...data, userId: uid, checklist } });
  redirect(`/cards/${card.id}`);
}

export async function updateCard(cardId: string, formData: FormData) {
  await ownCard(cardId);
  const { eventId: _eventId, ...data } = parseCard(formData);
  void _eventId; // 연결된 이벤트는 수정 화면에서 바꾸지 않는다
  await prisma.card.update({ where: { id: cardId }, data });
  redirect(`/cards/${cardId}`);
}

export async function deleteCard(cardId: string) {
  await ownCard(cardId);
  await prisma.card.delete({ where: { id: cardId } });
  redirect("/cards");
}

export async function addSpend(cardId: string, formData: FormData) {
  await ownCard(cardId);
  const v = z
    .object({ amount: z.coerce.number().int().min(1).max(100_000_000), spentAt: date, note: z.string().max(100).optional() })
    .parse({ ...Object.fromEntries(formData), note: formData.get("note") || undefined });
  await prisma.spendEntry.create({
    data: { cardId, amount: v.amount, spentAt: fromDateInput(v.spentAt), note: v.note ?? null },
  });
  refresh();
}

export async function deleteSpend(cardId: string, spendId: string) {
  z.string().max(50).parse(spendId);
  await ownCard(cardId);
  await prisma.spendEntry.deleteMany({ where: { id: spendId, cardId } });
  refresh();
}

export async function markBenefitReceived(cardId: string, formData: FormData) {
  await ownCard(cardId);
  const v = z.object({ amount: won, receivedAt: date }).parse(Object.fromEntries(formData));
  await prisma.card.update({
    where: { id: cardId },
    data: { benefitReceivedAmount: v.amount, benefitReceivedAt: fromDateInput(v.receivedAt) },
  });
  refresh();
}

export async function cancelCard(cardId: string, formData: FormData) {
  await ownCard(cardId);
  const v = z.object({ cancelledAt: date }).parse(Object.fromEntries(formData));
  await prisma.card.update({ where: { id: cardId }, data: { cancelledAt: fromDateInput(v.cancelledAt) } });
  refresh();
}

// 카드 정지: 해지·탈회가 아니라 환수에는 안 걸린다. 탈회 기준 카드사의 신규 자격에는 도움이 안 된다.
export async function suspendCard(cardId: string, formData: FormData) {
  await ownCard(cardId);
  const v = z.object({ suspendedAt: date }).parse(Object.fromEntries(formData));
  await prisma.card.update({ where: { id: cardId }, data: { suspendedAt: fromDateInput(v.suspendedAt) } });
  refresh();
}

export async function undoCardState(cardId: string, field: "benefit" | "cancel" | "suspend") {
  z.enum(["benefit", "cancel", "suspend"]).parse(field);
  await ownCard(cardId);
  await prisma.card.update({
    where: { id: cardId },
    data:
      field === "benefit"
        ? { benefitReceivedAt: null, benefitReceivedAmount: null }
        : field === "cancel"
          ? { cancelledAt: null }
          : { suspendedAt: null },
  });
  refresh();
}

// ---------- 수령 유의사항 체크리스트 ----------

async function updateChecklist(cardId: string, change: (list: ReturnType<typeof parseChecklist>) => void) {
  await ownCard(cardId);
  const card = await prisma.card.findUnique({ where: { id: cardId }, select: { checklist: true } });
  const list = parseChecklist(card?.checklist);
  change(list);
  await prisma.card.update({ where: { id: cardId }, data: { checklist: list } });
  refresh();
}

// Server Action 인자는 클라이언트가 바꿔 보낼 수 있다. 순번은 정수로 검사한다("__proto__" 같은 값 차단).
const itemIndex = z.number().int().min(0).max(29);

export async function toggleChecklistItem(cardId: string, index: number) {
  const i = itemIndex.parse(index);
  await updateChecklist(cardId, (list) => {
    if (i < list.length) list[i].done = !list[i].done;
  });
}

export async function addChecklistItem(cardId: string, formData: FormData) {
  const label = z.string().trim().min(1).max(100).parse(formData.get("label"));
  await updateChecklist(cardId, (list) => {
    if (list.length < 30) list.push({ label, done: false });
  });
}

export async function removeChecklistItem(cardId: string, index: number) {
  const i = itemIndex.parse(index);
  await updateChecklist(cardId, (list) => {
    if (i < list.length) list.splice(i, 1);
  });
}
