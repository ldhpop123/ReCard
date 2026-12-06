import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { toDateInput } from "@/lib/issuers";
import { updateCard } from "../../actions";
import { CardForm } from "../../card-form";

export default function EditCardPage({ params }: PageProps<"/cards/[id]/edit">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-8">
      <Suspense fallback={<p className="py-10 text-center text-sm text-neutral-500">불러오는 중…</p>}>
        <EditCard params={params} />
      </Suspense>
    </main>
  );
}

async function EditCard({ params }: { params: PageProps<"/cards/[id]/edit">["params"] }) {
  const session = await requireSession();
  const { id } = await params;
  const card = await prisma.card.findFirst({ where: { id, userId: session.user.id } });
  if (!card) notFound();

  return (
    <>
      <header className="pt-6 pb-4">
        <Link href={`/cards/${card.id}`} className="text-sm text-neutral-600">
          ← {card.name}
        </Link>
        <h1 className="mt-3 text-xl font-semibold tracking-tight">카드 수정</h1>
      </header>
      <CardForm
        action={updateCard.bind(null, card.id)}
        submitLabel="저장"
        values={{
          issuer: card.issuer,
          name: card.name,
          issuedAt: toDateInput(card.issuedAt),
          benefitAmount: card.benefitAmount,
          annualFee: card.annualFee,
          spendTargetType: card.spendTargetType,
          spendTarget: card.spendTarget,
          spendDeadline: toDateInput(card.spendDeadline),
          expectedPayoutAt: card.expectedPayoutAt ? toDateInput(card.expectedPayoutAt) : "",
          retentionMonths: card.retentionMonths,
          reissueBlockMonths: card.reissueBlockMonths,
          memo: card.memo ?? "",
        }}
      />
    </>
  );
}
