// 카드고릴라 캐시백 탭(/event)의 신규 가입 이벤트를 수집한다.
//
// 카드사 페이지(/event/detail/N)는 열릴 때 카드별 이벤트 데이터(상세 창 HTML 포함)를 한 번에 받아 온다.
// 카드를 하나씩 누르지 않고, 페이지를 평소처럼 열었을 때 브라우저가 받은 그 데이터를 읽는다.
// (카드고릴라 API를 따로 호출하지는 않는다.)
//
// 1. /event 에서 카드사별 이벤트 페이지 목록을 얻는다.
// 2. 카드사 페이지를 열고, 페이지가 받은 카드별 이벤트 데이터를 읽는다.
// 3. 상세 창 HTML에서 원문·조건·혜택 제공일을 뽑아 저장한다. 금액이 바뀌면 이력을 남긴다.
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
const PAGE_DELAY_MS = 3000;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type IssuerPage = { issuer: string; url: string };

// 카드사 페이지가 받아 오는 카드별 이벤트 데이터 중 쓰는 필드
type CardEvent = {
  idx: number;
  sort_type: string; // "card" 또는 카드가 아닌 항목
  sort_order: number;
  name: string;
  promo_event_text?: string | null;
  card_detail_text?: string | null;
  evt_start_time?: string | null; // "2026-12-01"
  evt_end_time?: string | null;
  card_img?: { url?: string | null } | null;
  detail?: string | null; // 상세 창 HTML
};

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

// "2026-12-01" → 한국 시간 그날 00:00 (end면 23:59:59)
function kstDate(ymd: string | null | undefined, end = false): Date | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  return new Date(`${ymd}T${end ? "23:59:59" : "00:00:00"}+09:00`);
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

// 카드사 페이지를 열고, 그때 페이지가 받은 카드별 이벤트 데이터를 돌려준다.
async function loadIssuerCards(page: Page, url: string): Promise<CardEvent[]> {
  const response = page.waitForResponse(
    (r) => r.url().includes("/v1/events/cards") && r.request().method() === "GET",
    { timeout: 60_000 },
  );
  await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
  const body = (await (await response).json()) as { data?: CardEvent[] };
  if (!Array.isArray(body.data)) throw new Error("카드 이벤트 데이터 형식이 바뀌었다");
  return body.data.filter((c) => c.name).sort((a, b) => a.sort_order - b.sort_order);
}

// 상세 창 HTML → 원문 텍스트와 요약. 브라우저의 DOMParser로 읽는다(스크립트는 실행되지 않는다).
async function parseDetail(page: Page, html: string): Promise<Detail> {
  // 주의: 이 콜백은 브라우저에서 돈다. 안에서 `const f = () => …`로 함수를 만들면
  // tsx가 __name 보조 함수를 끼워 넣어 브라우저에서 ReferenceError가 난다.
  const d = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "text/html");
    // 줄바꿈을 살려서 텍스트로 만든다.
    doc.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    doc.querySelectorAll("p, div, li, h1, h2, h3, h4").forEach((el) => el.append("\n"));
    const main = Array.from(doc.querySelectorAll(".timeline .events:not(.extra)")).find((s) =>
      /기간/.test(s.textContent ?? ""),
    );
    const wrap = doc.querySelector(".wrap") ?? doc.body;
    return {
      rawText: wrap.textContent ?? "",
      subjects: Array.from(doc.querySelectorAll(".timeline .events:not(.extra) .subj")).map((e) => e.textContent ?? ""),
      txt: main?.querySelector(".txt")?.textContent ?? "",
    };
  }, html);

  const rawText = d.rawText
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // 요약 섹션들의 줄 중 "30만원 이상 이용 시 20만원 캐시백"처럼 금액 조건이 적힌 첫 줄을 조건으로 쓴다.
  // ("이벤트 응모하고", "아래 이벤트 대상 카드로" 같은 안내 줄은 건너뛴다.)
  const lines = d.subjects.flatMap((s) => s.split("\n")).map((s) => s.trim()).filter(Boolean);
  const conditionText =
    lines.find((l) => /\d[\d.,]*\s*만?\s*원/.test(l) && /(이용|결제|사용|충전)/.test(l)) ??
    lines.find((l) => /\d[\d.,]*\s*만?\s*원/.test(l)) ??
    null;
  return {
    rawText,
    conditionText,
    periodText: d.txt.match(/기간\s*:\s*([^\n]+)/)?.[1]?.trim() ?? null,
    payoutText: d.txt.match(/혜택\s*(?:제공|지급)일\s*:?\s*([^\n]+)/)?.[1]?.trim() ?? null,
  };
}

// 이미지 주소는 수집한 데이터에서 오므로 카드고릴라 이미지 서버만 받는다.
const IMAGE_HOSTS = new Set(["d1c5n4ri2guedi.cloudfront.net", "www.card-gorilla.com"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function saveImage(name: string, url: string): Promise<string | null> {
  const parsed = new URL(url);
  const ext = (path.extname(parsed.pathname) || ".png").toLowerCase();
  if (parsed.protocol !== "https:" || !IMAGE_HOSTS.has(parsed.hostname) || !IMAGE_EXTS.has(ext)) {
    console.warn(`  이미지 건너뜀 (허용하지 않는 주소): ${url}`);
    return null;
  }
  // 이름은 sourceId(숫자와 영문 소문자)만 받는다. 이미지 폴더 밖으로 나가는 경로는 막는다.
  if (!/^[a-z0-9_-]+$/i.test(name)) return null;
  const file = `${name}${ext}`;
  const full = path.resolve(IMAGE_DIR, file);
  if (!full.startsWith(path.resolve(IMAGE_DIR) + path.sep)) return null;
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

async function saveEvent(issuer: string, url: string, c: CardEvent, detail: Detail | null, runStartedAt: Date) {
  // 수집 데이터의 값은 DB 키와 파일 이름에 쓰이므로 형식을 확인한다.
  if (!Number.isInteger(c.idx) || !/^[a-z0-9_]+$/i.test(c.sort_type)) {
    console.warn(`  [${issuer}] ${c.name}: 알 수 없는 형식이라 건너뜀 (idx=${c.idx}, sort_type=${c.sort_type})`);
    return;
  }
  // 카드는 카드고릴라 카드 ID, 카드가 아닌 항목(자동납부 캐시백 등)은 종류-ID
  const sourceId = c.sort_type === "card" ? String(c.idx) : `${c.sort_type}-${c.idx}`;
  const promoText = c.promo_event_text || c.card_detail_text || null;
  const imageUrl = c.card_img?.url ?? null;
  const imagePath = imageUrl ? await saveImage(sourceId, imageUrl).catch(() => null) : null;
  const rawText = detail?.rawText ?? "";

  const data = {
    sourceUrl: url,
    issuer,
    cardName: c.name,
    sortOrder: c.sort_order,
    promoText,
    benefitAmount: promoText ? parseAmount(promoText) : null,
    conditionText: detail?.conditionText ?? null,
    payoutText: detail?.payoutText ?? null,
    startsAt: kstDate(c.evt_start_time),
    endsAt: kstDate(c.evt_end_time, true),
    rawText,
    imagePath,
    imageSourceUrl: imageUrl,
    contentHash: sha256([promoText, rawText].join("\n")),
    status: "ACTIVE" as const,
    lastSeenAt: runStartedAt,
  };

  const key = { source_sourceId: { source: "cardgorilla", sourceId } };
  const before = await prisma.event.findUnique({
    where: key,
    select: { id: true, benefitAmount: true, promoText: true },
  });

  if (!before) {
    await prisma.event.create({ data: { source: "cardgorilla", sourceId, firstSeenAt: runStartedAt, ...data } });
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
    console.log(`  [${issuer}] ${c.name}: ${before.promoText} → ${data.promoText}`);
  } else {
    await prisma.event.update({ where: key, data });
  }
}

async function crawlIssuer(page: Page, { issuer, url }: IssuerPage, runStartedAt: Date) {
  const cards = await loadIssuerCards(page, url);
  const detailCache = new Map<string, Detail>(); // 여러 카드가 같은 상세 창을 쓰는 경우가 많다
  let noDetail = 0;

  for (const c of cards) {
    let detail: Detail | null = null;
    if (c.detail) {
      detail = detailCache.get(c.detail) ?? (await parseDetail(page, c.detail));
      detailCache.set(c.detail, detail);
    } else {
      noDetail++;
    }
    await saveEvent(issuer, url, c, detail, runStartedAt);
  }
  if (noDetail) console.warn(`  [${issuer}] 상세 내용 없는 항목 ${noDetail}건`);
  return cards.length;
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
