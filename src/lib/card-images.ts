import { prisma } from "@/lib/prisma";

type CardForImage = {
  id: string;
  issuer: string;
  name: string;
  event: { imagePath: string | null } | null;
};

// 내 카드의 카드 이미지. 이벤트에서 등록했으면 그 이벤트 이미지, 아니면 카드사·카드명이 같은 이벤트의 이미지.
export async function cardImagePaths(cards: CardForImage[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const missing = cards.filter((c) => {
    if (c.event?.imagePath) result.set(c.id, c.event.imagePath);
    return !c.event?.imagePath;
  });
  if (missing.length === 0) return result;

  const events = await prisma.event.findMany({
    where: { source: "cardgorilla", imagePath: { not: null }, cardName: { in: missing.map((c) => c.name) } },
    select: { issuer: true, cardName: true, imagePath: true },
  });
  const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  for (const c of missing) {
    const match = events.find((e) => e.issuer === c.issuer && norm(e.cardName) === norm(c.name));
    if (match?.imagePath) result.set(c.id, match.imagePath);
  }
  return result;
}
