import { z } from "zod";

// 카드마다 저장하는 수령 유의사항 체크리스트 (Card.checklist JSON)
export const checklistSchema = z.array(z.object({ label: z.string().min(1).max(100), done: z.boolean() })).max(30);
export type Checklist = z.infer<typeof checklistSchema>;

export function parseChecklist(value: unknown): Checklist {
  const r = checklistSchema.safeParse(value);
  return r.success ? r.data : [];
}

// 이벤트 원문에 나오는 조건으로 기본 항목을 만든다.
const RULES: { label: string; test: RegExp }[] = [
  { label: "이벤트 응모하기", test: /응모/ },
  { label: "온라인(홈페이지·앱)으로 발급받기", test: /온라인|홈페이지/ },
  { label: "마케팅 수신 동의 (혜택 받을 때까지 유지)", test: /마케팅/ },
  { label: "간편결제(○○Pay) 이용 조건 확인", test: /Pay\s*[\d,]+\s*원|페이로|PAY로|KB Pay|NH PAY/i },
  { label: "할부 이용 조건 확인", test: /할부\s*이용/ },
];

// 이벤트 없이 등록한 카드에 넣는 항목
const WITHOUT_EVENT = ["이벤트 응모하기", "마케팅 수신 동의 (혜택 받을 때까지 유지)"];

export function defaultChecklist(rawText: string | null | undefined): Checklist {
  const items = rawText ? RULES.filter((r) => r.test.test(rawText)).map((r) => r.label) : [...WITHOUT_EVENT];
  // 어느 이벤트든 확인할 것
  items.push("실적 제외 항목 확인 (상품권·세금·해외결제 등)", "혜택 입금 확인");
  return [...new Set(items)].map((label) => ({ label, done: false }));
}
