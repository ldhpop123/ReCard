// 카드고릴라 캐시백 탭(/event)의 신규 가입 이벤트를 수집한다.
//
// 카드사 페이지(/event/detail/N)는 열릴 때 카드별 이벤트 데이터(상세 창 HTML 포함)를 한 번에 받아 온다.
// 카드를 하나씩 누르지 않고, 페이지를 평소처럼 열었을 때 브라우저가 받은 그 데이터를 읽는다.
// (카드고릴라 API를 따로 호출하지는 않는다.)
//
// 1. /event 를 열어 카드사 목록과 로고를 저장한다.
// 2. 카드사 페이지마다 카드별 진행 중 이벤트를 저장한다. 1차 캐시백·지급 방식도 뽑는다. 금액이 바뀌면 이력을 남긴다.
// 3. "지난 이벤트" 페이지(/event/detail/61)에서 카드사별 지난 달 이벤트를 카드 단위로 저장한다.
// 4. 이번에 안 보인 진행 중 이벤트는 종료(ENDED)로 바꾼다. 실패한 카드사의 이벤트는 건드리지 않는다.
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
import { isExcludedIssuer } from "../src/lib/issuers";
import { applySummaries, summarizeNewEvents } from "./summarize";
import {
  cardIdFromImage,
  parseAmount,
  parseAnnualFee,
  parsePeriod,
  payoutMethod,
  pickCondition,
  primaryCashback,
} from "./extract";

const BASE = "https://www.card-gorilla.com";
const PAST_CORP_IDX = 61; // 캐시백 탭의 "지난 이벤트" 버튼이 여는 페이지
const IMAGE_DIR = process.env.CARD_IMAGE_DIR ?? path.resolve("data/card-images");
const PAGE_DELAY_MS = 3000;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type IssuerPage = { issuer: string; corpIdx: number; url: string };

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

type Corp = { idx: number; name: string; logo_img?: { url?: string | null } | null };
// 지난 이벤트 항목: title이 카드사 이름("삼성카드", "BC 바로카드"), subject는 "지난 이벤트"
type PastEntry = { title?: string | null; detail?: string | null };

// 상세 창 HTML 하나에서 뽑은 내용
type Detail = {
  rawText: string;
  header: string | null; // "최대 28.3만원 혜택"
  conditionText: string | null;
  periodText: string | null;
  payoutText: string | null;
  cards: { id: string; name: string; imageUrl: string }[]; // 상세 창의 "이벤트 대상 카드"
};

// "2026-12-01" → 한국 시간 그날 00:00 (end면 23:59:59)
function kstDate(ymd: string | null | undefined, end = false): Date | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  return new Date(`${ymd}T${end ? "23:59:59" : "00:00:00"}+09:00`);
}

function kstMonth(date: Date): string {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

// 페이지를 열면서 그 페이지가 받는 데이터 중 matcher에 맞는 응답 하나를 돌려준다.
async function openAndCapture<T>(page: Page, url: string, matcher: (u: string) => boolean): Promise<T> {
  const response = page.waitForResponse((r) => matcher(r.url()) && r.request().method() === "GET", {
    timeout: 60_000,
  });
  await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
  return (await (await response).json()) as T;
}

// /event: 카드사 타일(진행 중 이벤트가 있는 카드사)과 카드사 로고
async function loadIssuers(page: Page): Promise<IssuerPage[]> {
  const corps = await openAndCapture<Corp[]>(page, `${BASE}/event`, (u) => u.includes("/v1/card_corps/events"));
  const tiles = await page.$$eval("a.cashback", (as) =>
    as.map((a) => ({
      href: a.getAttribute("href") ?? "",
      text: (a as HTMLElement).innerText,
      img: a.querySelector("img")?.getAttribute("src") ?? null, // 캐시백 탭의 카드사 타일 이미지
    })),
  );
  const tileImage = new Map<number, string>();
  const pages = tiles
    .map((t) => ({ m: t.href.match(/^\/event\/detail\/(\d+)$/), text: t.text, img: t.img }))
    .filter((t): t is { m: RegExpMatchArray; text: string; img: string | null } => !!t.m)
    .map((t) => {
      if (t.img) tileImage.set(Number(t.m[1]), t.img);
      return t;
    })
    .map((t) => ({
      // "삼성카드\n\n최대 118만원 받기" → "삼성카드", "롯데카드 전용관" → "롯데카드"
      issuer: t.text.split("\n")[0].replace(/\s*전용관$/, "").trim(),
      corpIdx: Number(t.m[1]),
      url: `${BASE}/event/detail/${t.m[1]}`,
    }))
    .filter((p) => !isExcludedIssuer(p.issuer)); // 우리카드·BC카드는 다루지 않는다

  // 카드사 표(로고 버튼용). 타일 순서대로, 진행 중 이벤트가 있는 카드사만 hasLive.
  await prisma.issuer.updateMany({ data: { hasLive: false } });
  for (const [order, p] of pages.entries()) {
    // 카드사 이미지: 캐시백 탭의 카드사 타일 이미지(세로형), 없으면 카드사 로고
    const corp = Array.isArray(corps) ? corps.find((c) => c.idx === p.corpIdx) : undefined;
    const tileUrl = tileImage.get(p.corpIdx);
    const logoUrl = corp?.logo_img?.url;
    const logoPath =
      (tileUrl ? await saveImage(`issuer-${p.corpIdx}`, tileUrl).catch(() => null) : null) ??
      (logoUrl ? await saveImage(`corp-${p.corpIdx}`, logoUrl).catch(() => null) : null);
    await prisma.issuer.upsert({
      where: { corpIdx: p.corpIdx },
      create: { name: p.issuer, corpIdx: p.corpIdx, logoPath, sortOrder: order, hasLive: true },
      update: { name: p.issuer, logoPath: logoPath ?? undefined, sortOrder: order, hasLive: true },
    });
  }
  return pages;
}

// 상세 창 HTML → 원문 텍스트와 요약. 브라우저의 DOMParser로 읽는다(스크립트는 실행되지 않는다).
async function parseDetail(page: Page, html: string): Promise<Detail> {
  // 주의: 이 콜백은 브라우저에서 돈다. 안에서 `const f = () => …`로 함수를 만들면
  // tsx가 __name 보조 함수를 끼워 넣어 브라우저에서 ReferenceError가 난다.
  const d = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "text/html");
    const cards = Array.from(doc.querySelectorAll(".card-ctnr")).map((c) => ({
      img: c.querySelector("img")?.getAttribute("src") ?? "",
      name: (c.querySelector("b")?.textContent ?? "").trim(),
    }));
    // 줄바꿈을 살려서 텍스트로 만든다.
    doc.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    doc.querySelectorAll("p, div, li, h1, h2, h3, h4, h5, h6").forEach((el) => el.append("\n"));
    const main = Array.from(doc.querySelectorAll(".timeline .events:not(.extra)")).find((s) =>
      /기간/.test(s.textContent ?? ""),
    );
    const wrap = doc.querySelector(".wrap") ?? doc.body;
    return {
      rawText: wrap.textContent ?? "",
      header: doc.querySelector(".header .title-main")?.textContent ?? null,
      subjects: Array.from(doc.querySelectorAll(".timeline .events:not(.extra) .subj")).map((e) => e.textContent ?? ""),
      txt: main?.querySelector(".txt")?.textContent ?? "",
      cards,
    };
  }, html);

  const rawText = d.rawText
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return {
    rawText,
    header: d.header?.trim() || null,
    conditionText: pickCondition(d.subjects.flatMap((s) => s.split("\n"))),
    periodText: d.txt.match(/기간\s*:\s*([^\n]+)/)?.[1]?.trim() ?? null,
    payoutText: d.txt.match(/혜택\s*(?:제공|지급)일\s*:?\s*([^\n]+)/)?.[1]?.trim() ?? null,
    cards: d.cards
      .map((c) => ({ id: cardIdFromImage(c.img) ?? "", name: c.name, imageUrl: c.img }))
      .filter((c) => c.id && c.name),
  };
}

// 지난 이벤트 HTML: "<h6>10월 이벤트</h6>" 아래에 그달의 상세 창(.modal-promo)들이 이어진다.
async function splitPastByMonth(page: Page, html: string): Promise<{ label: string; modals: string[] }[]> {
  return page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "text/html");
    const root = doc.querySelector(".event_past") ?? doc.body;
    const out: { label: string; modals: string[] }[] = [];
    for (const el of Array.from(root.children)) {
      if (el.tagName === "H6") out.push({ label: (el.textContent ?? "").trim(), modals: [] });
      else if (el.classList.contains("modal-promo") && out.length) out[out.length - 1].modals.push(el.outerHTML);
    }
    return out;
  }, html);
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

async function saveLiveEvent(issuer: string, url: string, c: CardEvent, detail: Detail | null, runStartedAt: Date) {
  // 수집 데이터의 값은 DB 키와 파일 이름에 쓰이므로 형식을 확인한다.
  if (!Number.isInteger(c.idx) || !/^[a-z0-9_]+$/i.test(c.sort_type)) {
    console.warn(`  [${issuer}] ${c.name}: 알 수 없는 형식이라 건너뜀 (idx=${c.idx}, sort_type=${c.sort_type})`);
    return false;
  }
  // 카드는 카드고릴라 카드 ID, 카드가 아닌 항목(자동납부 캐시백 등)은 종류-ID
  const isCard = c.sort_type === "card";
  const sourceId = isCard ? String(c.idx) : `${c.sort_type}-${c.idx}`;
  const promoText = c.promo_event_text || c.card_detail_text || null;
  const imageUrl = c.card_img?.url ?? null;
  const imagePath = imageUrl ? await saveImage(sourceId, imageUrl).catch(() => null) : null;
  const rawText = detail?.rawText ?? "";
  const conditionText = detail?.conditionText ?? null;

  const data = {
    sourceUrl: url,
    issuer,
    cardName: c.name,
    sortOrder: c.sort_order,
    promoText,
    benefitAmount: promoText ? parseAmount(promoText) : null,
    primaryCashback: primaryCashback(conditionText, rawText, promoText),
    payoutMethod: payoutMethod(rawText),
    cardKey: isCard ? String(c.idx) : null,
    conditionText,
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
  return true;
}

async function crawlIssuer(page: Page, { issuer, url }: IssuerPage, runStartedAt: Date) {
  const body = await openAndCapture<{ data?: CardEvent[] }>(page, url, (u) => u.includes("/v1/events/cards"));
  if (!Array.isArray(body.data)) throw new Error("카드 이벤트 데이터 형식이 바뀌었다");
  const cards = body.data.filter((c) => c.name).sort((a, b) => a.sort_order - b.sort_order);

  const detailCache = new Map<string, Detail>(); // 여러 카드가 같은 상세 창을 쓰는 경우가 많다
  let saved = 0;
  for (const c of cards) {
    let detail: Detail | null = null;
    if (c.detail) {
      detail = detailCache.get(c.detail) ?? (await parseDetail(page, c.detail));
      detailCache.set(c.detail, detail);
    }
    if (await saveLiveEvent(issuer, url, c, detail, runStartedAt)) saved++;
  }
  return saved;
}

// 지난 이벤트: 카드사별 HTML을 달별·상세 창별로 나누고, 상세 창의 대상 카드마다 한 행씩 저장한다.
async function crawlPast(page: Page) {
  const url = `${BASE}/event/detail/${PAST_CORP_IDX}`;
  const body = await openAndCapture<{ data?: PastEntry[] }>(
    page,
    url,
    (u) => u.includes("/v1/events?") && u.includes(`corp_idx=${PAST_CORP_IDX}`),
  );
  if (!Array.isArray(body.data)) throw new Error("지난 이벤트 데이터 형식이 바뀌었다");

  let saved = 0;
  for (const entry of body.data) {
    const issuer = (entry.title ?? "").replace(/\s*전용관$/, "").trim();
    if (!issuer || !entry.detail || isExcludedIssuer(issuer)) continue;
    for (const { label, modals } of await splitPastByMonth(page, entry.detail)) {
      for (const html of modals) {
        const detail = await parseDetail(page, html);
        const { startsAt, endsAt } = parsePeriod(detail.periodText);
        // "10월 이벤트" + 기간의 연도 → "2026-10". 기간이 없으면 건너뛴다.
        const monthNum = label.match(/(\d{1,2})\s*월/)?.[1];
        if (!startsAt || !monthNum) continue;
        const month = `${kstMonth(startsAt).slice(0, 4)}-${monthNum.padStart(2, "0")}`;
        const promoText = detail.header;
        for (const card of detail.cards) {
          const sourceId = `${month}-${card.id}`;
          const data = {
            sourceUrl: url,
            issuer,
            cardName: card.name,
            promoText,
            benefitAmount: promoText ? parseAmount(promoText) : null,
            primaryCashback: primaryCashback(detail.conditionText, detail.rawText, promoText),
            payoutMethod: payoutMethod(detail.rawText),
            cardKey: card.id,
            month,
            conditionText: detail.conditionText,
            payoutText: detail.payoutText,
            startsAt,
            endsAt,
            rawText: detail.rawText,
            imageSourceUrl: card.imageUrl,
            contentHash: sha256(detail.rawText),
            status: "ENDED" as const,
          };
          await prisma.event.upsert({
            where: { source_sourceId: { source: "cardgorilla-past", sourceId } },
            create: { source: "cardgorilla-past", sourceId, ...data },
            update: data,
          });
          saved++;
        }
      }
    }
  }
  return saved;
}

// 카드 상세(/card/detail/{id})가 받는 카드 데이터에서 연회비·전월 실적을 가져온다.
// 연회비는 거의 안 바뀌므로 처음 보는 카드와 30일 지난 카드만 다시 본다.
type CardApi = { idx?: number; name?: string; annual_fee_basic?: string | null; pre_month_money?: number | string | null };
const CARD_INFO_MAX_AGE_DAYS = 30;

async function crawlCardInfo(page: Page) {
  const live = await prisma.event.findMany({
    where: { source: "cardgorilla", status: "ACTIVE", cardKey: { not: null } },
    select: { cardKey: true },
    distinct: ["cardKey"],
  });
  const keys = live.map((e) => e.cardKey).filter((k): k is string => !!k && /^\d+$/.test(k));
  const fresh = new Set(
    (
      await prisma.cardInfo.findMany({
        where: { cardKey: { in: keys }, checkedAt: { gt: new Date(Date.now() - CARD_INFO_MAX_AGE_DAYS * 86_400_000) } },
        select: { cardKey: true },
      })
    ).map((c) => c.cardKey),
  );
  const todo = keys.filter((k) => !fresh.has(k));
  let saved = 0;
  for (const key of todo) {
    await sleep(1500);
    try {
      const card = await openAndCapture<CardApi>(page, `${BASE}/card/detail/${key}`, (u) =>
        new RegExp(`/v1/cards/${key}(\\?|$)`).test(u),
      );
      const { fee, text } = parseAnnualFee(card.annual_fee_basic);
      const prev = Number(card.pre_month_money);
      const data = {
        name: card.name ?? "",
        annualFee: fee,
        annualFeeText: text,
        prevMonthSpend: Number.isFinite(prev) && prev > 0 ? Math.round(prev) : null,
        checkedAt: new Date(),
      };
      await prisma.cardInfo.upsert({ where: { cardKey: key }, create: { cardKey: key, ...data }, update: data });
      saved++;
    } catch (e) {
      console.warn(`  카드 정보 ${key}: 실패`, (e as Error).message.split("\n")[0]);
    }
  }
  if (todo.length) console.log(`  카드 정보(연회비): ${saved}/${todo.length}건`);
}

async function crawlOnce(): Promise<{ total: number; failedIssuers: string[] }> {
  const runStartedAt = new Date();
  await mkdir(IMAGE_DIR, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: "ko-KR" });
  const doneIssuers: string[] = [];
  const failedIssuers: string[] = [];
  let total = 0;

  try {
    // CRAWL_ISSUERS="삼성카드,현대카드" 처럼 주면 그 카드사만 수집한다 (디버깅용).
    const only = process.env.CRAWL_ISSUERS?.split(",").map((s) => s.trim());
    const issuers = (await loadIssuers(page)).filter((i) => !only || only.includes(i.issuer));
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
        failedIssuers.push(issuerPage.issuer);
      }
    }

    await sleep(PAGE_DELAY_MS);
    try {
      console.log(`  지난 이벤트: ${await crawlPast(page)}건`);
    } catch (e) {
      console.error("  지난 이벤트: 실패", (e as Error).message);
    }

    try {
      await crawlCardInfo(page);
    } catch (e) {
      console.error("  카드 정보: 실패", (e as Error).message);
    }
  } finally {
    await browser.close();
  }

  // 수집에 성공한 카드사에서 이번에 안 보인 진행 중 이벤트만 종료 처리
  const ended = await prisma.event.updateMany({
    where: {
      source: "cardgorilla",
      issuer: { in: doneIssuers },
      status: "ACTIVE",
      lastSeenAt: { lt: runStartedAt },
    },
    data: { status: "ENDED" },
  });
  console.log(`완료: 진행 중 ${total}건 저장, ${ended.count}건 종료 처리`);

  // 원문이 새로 생기거나 바뀐 이벤트만 LLM으로 정리한다.
  await summarizeNewEvents(prisma).catch((e) => console.error("LLM 정리 실패", e));
  await applySummaries(prisma).catch((e) => console.error("LLM 정리 반영 실패", e));

  // 카드사를 하나도 못 읽었으면 실행 실패로 본다 (사이트 구조가 바뀐 경우 등)
  if (doneIssuers.length === 0) throw new Error("카드사 이벤트를 하나도 읽지 못했다");
  return { total, failedIssuers };
}

// 실행 기록: 시작할 때 한 줄 만들고, 끝나면 결과를 채운다. 웹앱이 이걸 보고 수집이 멈췄는지 판단한다.
async function recordedCrawl() {
  const run = await prisma.crawlRun.create({ data: { failedIssuers: [] } }).catch(() => null);
  try {
    const { total, failedIssuers } = await crawlOnce();
    if (run) {
      await prisma.crawlRun.update({
        where: { id: run.id },
        data: { finishedAt: new Date(), ok: failedIssuers.length === 0, liveCount: total, failedIssuers },
      });
    }
  } catch (e) {
    console.error("수집 실패", e);
    if (run) {
      await prisma.crawlRun
        .update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: false, error: String((e as Error).message ?? e).slice(0, 500) } })
        .catch(() => {});
    }
  }
}

async function main() {
  const loop = process.argv.includes("--loop");
  const hours = Number(process.env.CRAWL_INTERVAL_HOURS ?? 12);
  do {
    await recordedCrawl();
    if (loop) {
      console.log(`${hours}시간 뒤 다시 수집`);
      await sleep(hours * 60 * 60 * 1000);
    }
  } while (loop);
  await prisma.$disconnect();
}

main();
