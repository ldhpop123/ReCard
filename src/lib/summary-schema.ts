import { z } from "zod";

// LLM이 이벤트 원문을 정리한 결과. 수집기가 만들고 웹앱이 보여준다.
// 원문에 없는 값은 null로 두게 한다(추측 금지).
const ymd = z.string().describe("YYYY-MM-DD");

export const SummarySchema = z.object({
  headline: z.string().describe("한 줄 요약. 예: '30만원 이상 쓰면 20만원 캐시백'"),
  primary: z
    .object({
      cashbackWon: z.number().int().nullable().describe("1차(주) 이벤트 캐시백 금액, 원"),
      spendWon: z.number().int().nullable().describe("1차 이벤트를 받기 위해 써야 하는 금액, 원"),
      spendType: z.enum(["누적", "월별"]).nullable(),
      spendStart: ymd.nullable().describe("실적(이용) 기간 시작"),
      spendEnd: ymd.nullable().describe("실적(이용) 기간 끝"),
      condition: z.string().nullable().describe("1차 이벤트 조건 원문 요약"),
    })
    .describe("1차 이벤트: 응모하고 대상 카드로 일정 금액을 쓰면 받는 주 캐시백"),
  applyBy: ymd.nullable().describe("응모·신청 마감일"),
  payout: z.object({
    method: z.enum(["결제대금 차감", "계좌 입금", "포인트", "상품권", "기타"]).nullable(),
    when: z.string().nullable().describe("혜택 제공 시점. 예: '2027-02-17 이후', '발급 다음 달부터 3개월 이내'"),
  }),
  extras: z
    .array(
      z.object({
        title: z.string().describe("추가 혜택 이름. 예: '해외 결제 시 최대 50만원'"),
        cashbackWon: z.number().int().nullable(),
        condition: z.string().nullable(),
      }),
    )
    .describe("1차 외 추가 혜택(해외 결제, 자동납부, 마케팅 동의 추가분 등)"),
  newCustomerRule: z.string().nullable().describe("신규 대상 기준. 예: '최근 6개월 삼성 신용카드 이용·탈회 이력 없음'"),
  requirements: z.array(z.string()).describe("혜택을 받으려면 해야 할 일. 예: '이벤트 응모', '마케팅 수신 동의 유지'"),
  excluded: z.array(z.string()).describe("실적에서 빠지는 결제나 대상 제외 조건, 짧게"),
  clawback: z.string().nullable().describe("환수 조건. 예: '혜택 받은 달부터 12개월 안에 탈회하면 환수'"),
  keepMonths: z.number().int().nullable().describe("환수되지 않으려면 유지해야 하는 개월 수"),
  confidence: z.enum(["high", "low"]).describe("원문에서 1차 금액·기간을 확실히 찾았으면 high"),
  unclear: z.array(z.string()).describe("원문만으로 확실하지 않은 점"),
});

export type Summary = z.infer<typeof SummarySchema>;

export function parseSummary(value: unknown): Summary | null {
  const r = SummarySchema.safeParse(value);
  return r.success ? r.data : null;
}
