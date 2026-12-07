import { prisma } from "@/lib/prisma";

// 수집기는 12시간마다 돈다. 한 번 빠진 것까지는 봐주고, 마지막 성공이 25시간보다 오래되면 멈춘 것으로 본다.
const STALE_HOURS = 25;

export type CrawlProblem = { level: "stale" | "failed" | "partial"; message: string };

export async function crawlProblem(now = new Date()): Promise<CrawlProblem | null> {
  const [latest, lastSuccess] = await Promise.all([
    prisma.crawlRun.findFirst({ orderBy: { startedAt: "desc" } }),
    prisma.crawlRun.findFirst({ where: { finishedAt: { not: null }, error: null }, orderBy: { startedAt: "desc" } }),
  ]);

  // 실행 기록이 아직 없으면(기록 기능 도입 전) 이벤트의 마지막 수집 시각으로 판단한다.
  const lastOkAt =
    lastSuccess?.finishedAt ??
    (latest ? null : (await prisma.event.aggregate({ _max: { lastSeenAt: true }, where: { source: "cardgorilla" } }))._max.lastSeenAt);

  const hours = lastOkAt ? Math.floor((now.getTime() - lastOkAt.getTime()) / 3_600_000) : null;
  if (hours === null || hours >= STALE_HOURS) {
    return {
      level: "stale",
      message: hours === null ? "이벤트 수집 기록이 없어요." : `이벤트 수집이 ${hours}시간째 멈췄어요. 수집기를 확인해 주세요.`,
    };
  }
  if (latest?.finishedAt && latest.error) {
    return { level: "failed", message: `최근 수집이 실패했어요: ${latest.error}` };
  }
  if (latest?.finishedAt && latest.failedIssuers.length > 0) {
    return { level: "partial", message: `일부 카드사를 수집하지 못했어요: ${latest.failedIssuers.join(", ")}` };
  }
  return null;
}
