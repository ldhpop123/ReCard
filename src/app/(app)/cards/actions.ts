"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { fromDateInput } from "@/lib/issuers";

// Server Action은 직접 POST로도 부를 수 있으므로, 처리마다 로그인과 카드 주인을 확인한다.
async function userId(): Promise<string> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("로그인이 필요합니다");
  return session.user.id;
}

async function ownCard(cardId: string) {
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
  retentionMonths: z.coerce.number().int().min(0).max(60),
  reissueBlockMonths: z.coerce.number().int().min(0).max(60),
  memo: z.string().max(5000).optional(),
  eventId: z.string().max(50).optional(),
});

function parseCard(formData: FormData) {
  const raw = Object.fromEntries(formData);
  const v = cardSchema.parse({ ...raw, memo: raw.memo || undefined, eventId: raw.eventId || undefined });
  return {
    issuer: v.issuer,
    name: v.name,
    issuedAt: fromDateInput(v.issuedAt),
    benefitAmount: v.benefitAmount,
    annualFee: v.annualFee,
    spendTargetType: v.spendTargetType,
    spendTarget: v.spendTarget,
    spendDeadline: fromDateInput(v.spendDeadline, true),
    retentionMonths: v.retentionMonths,
    reissueBlockMonths: v.reissueBlockMonths,
    memo: v.memo ?? null,
    eventId: v.eventId ?? null,
  };
}

export async function createCard(formData: FormData) {
  const uid = await userId();
  const data = parseCard(formData);
  if (data.eventId && !(await prisma.event.findUnique({ where: { id: data.eventId }, select: { id: true } }))) {
    data.eventId = null;
  }
  const card = await prisma.card.create({ data: { ...data, userId: uid } });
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

export async function undoCardState(cardId: string, field: "benefit" | "cancel") {
  await ownCard(cardId);
  await prisma.card.update({
    where: { id: cardId },
    data:
      field === "benefit"
        ? { benefitReceivedAt: null, benefitReceivedAmount: null }
        : { cancelledAt: null },
  });
  refresh();
}
