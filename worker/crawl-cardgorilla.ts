// 카드고릴라 캐시백 탭(/event)의 신규 가입 이벤트를 수집한다.
//
// 1. /event 에서 카드사별 이벤트 페이지(/event/detail/N) 목록을 얻는다.
// 2. 카드사 페이지마다 카드 목록(이름, 이미지, 혜택 문구)을 읽는다.
// 3. 카드를 하나씩 눌러 뜨는 상세 창의 원문(조건, 기간, 유의사항)을 그대로 저장한다.
// 4. 이번에 안 보인 이벤트는 종료(ENDED)로 바꾼다. 실패한 카드사의 이벤트는 건드리지 않는다.
//
// 실행: npm run crawl            (한 번)
//       npm run crawl -- --loop  (CRAWL_INTERVAL_HOURS 간격으로 반복)

import "dotenv/config";
import { createHash } from "node:crypto";
import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const BASE = "https://www.card-gorilla.com";
const IMAGE_DIR = process.env.CARD_IMAGE_DIR ?? path.resolve("data/card-images");
const CLICK_DELAY_MS = 1500;
const PAGE_DELAY_MS = 3000;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type IssuerPage = { issuer: string; url: string };
type ListItem = { name: string; promoText: string; imageUrl: string | null };
type Detail = {
  rawText: string;
  conditionText: string | null;
  periodText: string | null;
  payoutText: string | null;
};

// "28.3만원 혜택" → 283000, "5,000원" → 5000
export function parseAmount(text: string): number | null {
  const man = text.match(/([\d.,]+)\s*만\s*원/);
  if (man) return Math.round(parseFloat(man[1].replace(/,/g, "")) * 10000);
  const won = text.match(/([\d,]+)\s*원/);
  if (won) return parseInt(won[1].replace(/,/g, ""), 10);
  return null;
}

// "2026.12.1 ~ 2026.12.31", "26.12.1 ~ 26.12.31", "2026. 12. 1 – 12. 31"
// → 한국 시간 기준 시작일 00:00, 종료일 23:59:59
export function parsePeriod(text: string | null): { startsAt: Date | null; endsAt: Date | null } {
  const m = text?.match(
    /(\d{2,4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*[~\-–]\s*(?:(\d{2,4})\.\s*)?(\d{1,2})\.\s*(\d{1,2})/,
  );
  if (!m) return { startsAt: null, endsAt: null };
  const pad = (s: string) => s.padStart(2, "0");
  const year = (y: string) => (y.length === 2 ? `20${y}` : y);
  const [, y1, m1, d1, y2, m2, d2] = m;
  return {
    startsAt: new Date(`${year(y1)}-${pad(m1)}-${pad(d1)}T00:00:00+09:00`),
    endsAt: new Date(`${year(y2 ?? y1)}-${pad(m2)}-${pad(d2)}T23:59:59+09:00`),
  };
}

function cardIdFromImage(url: string | null): string | null {
  return url?.match(/\/card\/(\d+)\//)?.[1] ?? null;
}

async function listIssuerPages(page: Page): Promise<IssuerPage[]> {
  await page.goto(`${BASE}/event`, { waitUntil: "networkidle", timeout: 60_000 });
  const tiles = await page.$$eval("a.cashback", (as) =>
    as.map((a) => ({ href: a.getAttribute("href") ?? "", text: (a as HTMLElement).innerText })),
  );
  return tiles
    .filter((t) => /^\/event\/detail\/\d+$/.test(t.href))
    .map((t) => ({
      // "삼성카드\n\n최대 118만원 받기" → "삼성카드", "롯데카드 전용관" → "롯데카드"
      issuer: t.text.split("\n")[0].replace(/\s*전용관$/, "").trim(),
      url: BASE + t.href,
    }));
}

async function readList(page: Page): Promise<ListItem[]> {
  return page.$$eval(".event_lst .ctnr a", (as) =>
    as.map((a) => ({
      name: (a.querySelector(".name") as HTMLElement | null)?.innerText.trim() ?? "",
      promoText: (a.querySelector(".promo") as HTMLElement | null)?.innerText.trim() ?? "",
      imageUrl: a.querySelector("img")?.getAttribute("src") ?? null,
    })),
  );
}

// 페이지에 잠시 머물면 하단 배너 팝업(.bn_layer)이 뜬다. 아래쪽 카드를 가려 클릭을 막고
// Esc 입력도 가로채므로, 카드를 누르기 전과 상세 창을 닫기 전에 치운다.
async function dismissBanners(page: Page) {
  await page.evaluate(() => {
    document.querySelectorAll(".bn_layer").forEach((el) => el.closest(".q-dialog")?.remove());
  });
}

async function openModal(page: Page, index: number): Promise<boolean> {
  // 직전 상세 창이 닫히는 애니메이션 중에 누르면 배경만 눌리고 창이 안 뜰 수 있어 한 번 더 시도한다.
  for (let attempt = 0; attempt < 2; attempt++) {
    await dismissBanners(page);
    await page.locator(".event_lst .ctnr a").nth(index).click({ timeout: 10_000 });
    const opened = await page
      .locator(".modal-promo .wrap")
      .filter({ hasText: /\S/ })
      .waitFor({ state: "visible", timeout: 6_000 })
      .then(() => true)
      .catch(() => false);
    if (opened) return true;
    await sleep(1_000);
  }
  return false;
}

async function readDetail(page: Page, index: number): Promise<Detail | null> {
  if (!(await openModal(page, index))) return null; // 상세 창 없이 외부 링크로 가는 항목
  const modal = page.locator(".modal-promo");
  let detail: { rawText: string; subj: string | null; periodLine: string | null; payoutLine: string | null };
  try {
    // 주의: 이 콜백은 브라우저에서 돈다. 안에서 `const f = () => …`로 함수를 만들면
    // tsx가 __name 보조 함수를 끼워 넣어 브라우저에서 ReferenceError가 난다.
    detail = await modal.evaluate((el) => {
      // 요약 섹션 중 "기간"이 적힌 첫 섹션이 주 이벤트다.
      const main = Array.from(el.querySelectorAll(".timeline .events:not(.extra)")).find((s) =>
        /기간/.test((s as HTMLElement).innerText),
      ) as HTMLElement | undefined;
      const subjEl = main?.querySelector(".subj") as HTMLElement | null | undefined;
      const txtEl = main?.querySelector(".txt") as HTMLElement | null | undefined;
      const txt = txtEl?.innerText ?? "";
      const wrap = el.querySelector(".wrap") as HTMLElement | null;
      return {
        rawText: wrap ? wrap.innerText.trim() : "",
        subj: subjEl ? subjEl.innerText : null,
        periodLine: txt.match(/기간\s*:\s*([^\n]+)/)?.[1] ?? null,
        payoutLine: txt.match(/혜택\s*(?:제공|지급)일\s*:?\s*([^\n]+)/)?.[1] ?? null,
      };
    });
  } finally {
    // 읽기에 실패해도 상세 창은 꼭 닫는다. 열린 채로 두면 다음 클릭이 막힌다.
    await dismissBanners(page);
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden", timeout: 5_000 }).catch(async () => {
      await page.locator(".modal-promo .btn-close").click().catch(() => {});
    });
  }
  // "아래 이벤트 대상 카드로\n30만원 이상 이용 시 20만원 캐시백" → 마지막 줄
  const condition = detail.subj?.split("\n").map((s) => s.trim()).filter(Boolean).at(-1) ?? null;
  return {
    rawText: detail.rawText,
    conditionText: condition,
    periodText: detail.periodLine,
    payoutText: detail.payoutLine,
  };
}

// 이미지 주소는 수집한 페이지에서 오므로 카드고릴라 이미지 서버만 받는다.
const IMAGE_HOSTS = new Set(["d1c5n4ri2guedi.cloudfront.net", "www.card-gorilla.com"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function saveImage(cardId: string, url: string): Promise<string | null> {
  const parsed = new URL(url);
  const ext = (path.extname(parsed.pathname) || ".png").toLowerCase();
  if (parsed.protocol !== "https:" || !IMAGE_HOSTS.has(parsed.hostname) || !IMAGE_EXTS.has(ext)) {
    console.warn(`  이미지 건너뜀 (허용하지 않는 주소): ${url}`);
    return null;
  }
  const file = `${cardId}${ext}`;
  const full = path.join(IMAGE_DIR, file);
  try {
    await access(full);
    return file; // 이미 받아 둔 이미지
  } catch {}
  const res = await fetch(parsed, { redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) return null;
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_IMAGE_BYTES) return null;
  await writeFile(full, body);
  return file;
}

async function crawlIssuer(page: Page, { issuer, url }: IssuerPage, runStartedAt: Date) {
  await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
  const items = await readList(page);
  let saved = 0;

  for (const [i, item] of items.entries()) {
    if (!item.name) continue;
    await sleep(CLICK_DELAY_MS);
    const detail = await readDetail(page, i).catch((e) => {
      console.warn(`  [${issuer}] ${item.name}: 상세 창 읽기 실패`, e.message.split("\n")[0]);
      return null;
    });
    if (!detail) console.warn(`  [${issuer}] ${item.name}: 상세 창 없음 → ${page.url()}`);

    // 어떤 카드는 상세 창 대신 카드 상세 페이지(/card/detail/N)로 이동한다.
    // 이동한 주소를 이벤트 링크로 남기고, 카드사 페이지로 돌아온다.
    let landedUrl: string | null = null;
    if (page.url() !== url) {
      landedUrl = page.url();
      await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
    }

    const cardId = cardIdFromImage(item.imageUrl);
    const sourceId = cardId ?? `name-${sha256(issuer + item.name).slice(0, 16)}`;
    const rawText = detail?.rawText ?? "";
    const { startsAt, endsAt } = parsePeriod(detail?.periodText ?? null);
    const imagePath =
      item.imageUrl && cardId ? await saveImage(cardId, item.imageUrl).catch(() => null) : null;

    // 상세 창을 못 읽은 경우에는 목록 정보만 갱신하고, 이전에 저장한 원문·조건·기간은 그대로 둔다.
    const data = {
      sourceUrl: landedUrl ?? url,
      issuer,
      cardName: item.name,
      sortOrder: i,
      promoText: item.promoText || null,
      benefitAmount: item.promoText ? parseAmount(item.promoText) : null,
      imagePath,
      imageSourceUrl: item.imageUrl,
      status: "ACTIVE" as const,
      lastSeenAt: runStartedAt,
      ...(detail && {
        conditionText: detail.conditionText,
        payoutText: detail.payoutText,
        startsAt,
        endsAt,
        rawText,
        contentHash: sha256([item.promoText, rawText].join("\n")),
      }),
    };

    const key = { source_sourceId: { source: "cardgorilla", sourceId } };
    const before = await prisma.event.findUnique({
      where: key,
      select: { id: true, benefitAmount: true, promoText: true },
    });

    if (!before) {
      await prisma.event.create({
        data: {
          source: "cardgorilla",
          sourceId,
          firstSeenAt: runStartedAt,
          rawText: "",
          contentHash: sha256(item.promoText),
          ...data,
        },
      });
    } else if (
      before.benefitAmount !== null &&
      data.benefitAmount !== null &&
      before.benefitAmount !== data.benefitAmount
    ) {
      // 같은 카드의 혜택 금액이 바뀌었다: 이력을 남기고 직전 금액을 기록한다.
      await prisma.$transaction([
        prisma.eventBenefitChange.create({
          data: {
            eventId: before.id,
            fromAmount: before.benefitAmount,
            toAmount: data.benefitAmount,
            fromText: before.promoText,
            toText: data.promoText,
            changedAt: runStartedAt,
          },
        }),
        prisma.event.update({
          where: key,
          data: { ...data, prevBenefitAmount: before.benefitAmount, benefitChangedAt: runStartedAt },
        }),
      ]);
      console.log(`  [${issuer}] ${item.name}: ${before.promoText} → ${data.promoText}`);
    } else {
      await prisma.event.update({ where: key, data });
    }
    saved++;
  }
  return saved;
}

async function crawlOnce() {
  const runStartedAt = new Date();
  await mkdir(IMAGE_DIR, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: "ko-KR" });
  const doneIssuers: string[] = [];
  let total = 0;

  try {
    // CRAWL_ISSUERS="삼성카드,현대카드" 처럼 주면 그 카드사만 수집한다 (디버깅용).
    const only = process.env.CRAWL_ISSUERS?.split(",").map((s) => s.trim());
    const issuers = (await listIssuerPages(page)).filter((i) => !only || only.includes(i.issuer));
    console.log(`카드사 ${issuers.length}곳: ${issuers.map((i) => i.issuer).join(", ")}`);
    for (const issuerPage of issuers) {
      await sleep(PAGE_DELAY_MS);
      try {
        const n = await crawlIssuer(page, issuerPage, runStartedAt);
        console.log(`  ${issuerPage.issuer}: ${n}건`);
        total += n;
        doneIssuers.push(issuerPage.issuer);
      } catch (e) {
        console.error(`  ${issuerPage.issuer}: 실패`, (e as Error).message);
      }
    }
  } finally {
    await browser.close();
  }

  // 수집에 성공한 카드사에서 이번에 안 보인 이벤트만 종료 처리
  const ended = await prisma.event.updateMany({
    where: {
      source: "cardgorilla",
      issuer: { in: doneIssuers },
      status: "ACTIVE",
      lastSeenAt: { lt: runStartedAt },
    },
    data: { status: "ENDED" },
  });
  console.log(`완료: ${total}건 저장, ${ended.count}건 종료 처리`);
}

async function main() {
  const loop = process.argv.includes("--loop");
  const hours = Number(process.env.CRAWL_INTERVAL_HOURS ?? 12);
  do {
    try {
      await crawlOnce();
    } catch (e) {
      console.error("수집 실패", e);
    }
    if (loop) {
      console.log(`${hours}시간 뒤 다시 수집`);
      await sleep(hours * 60 * 60 * 1000);
    }
  } while (loop);
  await prisma.$disconnect();
}

main();
