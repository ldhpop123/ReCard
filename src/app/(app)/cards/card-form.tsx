import { ISSUERS } from "@/lib/issuers";

export type CardFormValues = {
  issuer: string;
  name: string;
  issuedAt: string; // YYYY-MM-DD
  benefitAmount: number | "";
  annualFee: number | "";
  spendTargetType: "CUMULATIVE" | "MONTHLY";
  spendTarget: number | "";
  spendDeadline: string;
  expectedPayoutAt: string; // 비어 있을 수 있다
  retentionMonths: number;
  reissueBlockMonths: number;
  memo: string;
  eventId?: string;
};

const input =
  "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2.5 text-base outline-none focus:border-neutral-900";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-neutral-700">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

export function CardForm({
  action,
  values,
  submitLabel,
}: {
  action: (formData: FormData) => Promise<void>;
  values: CardFormValues;
  submitLabel: string;
}) {
  return (
    // key: 다른 이벤트에서 들어오면 폼을 새로 만든다. 안 그러면 이전에 채운 값(카드명 등)이 남는다.
    <form key={values.eventId ?? values.name ?? "new"} action={action} className="space-y-5">
      {values.eventId && <input type="hidden" name="eventId" value={values.eventId} />}

      <div className="grid grid-cols-[2fr_3fr] gap-3">
        <Field label="카드사">
          <select name="issuer" defaultValue={values.issuer} required className={input}>
            {!values.issuer && <option value="">선택</option>}
            {[...new Set([values.issuer, ...ISSUERS].filter(Boolean))].map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </Field>
        <Field label="카드명">
          <input name="name" defaultValue={values.name} required maxLength={100} autoComplete="off" className={input} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="발급일">
          <input type="date" name="issuedAt" defaultValue={values.issuedAt} required className={input} />
        </Field>
        <Field label="실적 마감일">
          <input type="date" name="spendDeadline" defaultValue={values.spendDeadline} required className={input} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="받을 혜택 (원)">
          <input type="number" inputMode="numeric" name="benefitAmount" defaultValue={values.benefitAmount} required min={0} step={1} className={input} />
        </Field>
        <Field label="연회비 (원)">
          <input type="number" inputMode="numeric" name="annualFee" defaultValue={values.annualFee} required min={0} step={1} className={input} />
        </Field>
      </div>

      <div className="grid grid-cols-[2fr_3fr] gap-3">
        <Field label="실적 방식">
          <select name="spendTargetType" defaultValue={values.spendTargetType} className={input}>
            <option value="CUMULATIVE">기간 누적</option>
            <option value="MONTHLY">매달</option>
          </select>
        </Field>
        <Field label="실적 조건 (원)" hint="매달 방식이면 한 달 기준 금액">
          <input type="number" inputMode="numeric" name="spendTarget" defaultValue={values.spendTarget} required min={0} step={1} className={input} />
        </Field>
      </div>

      <Field label="예상 혜택 제공일" hint="유지 기간은 이날(받으면 받은 날)부터 셉니다">
        <input type="date" name="expectedPayoutAt" defaultValue={values.expectedPayoutAt} className={input} />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="유지 조건 (개월)" hint="혜택 받은 뒤 이 기간 안에 탈회하면 환수">
          <input type="number" inputMode="numeric" name="retentionMonths" defaultValue={values.retentionMonths} required min={0} max={60} className={input} />
        </Field>
        <Field label="재발급 제한 (개월)" hint="이용 기준 카드사는 마지막 사용 후, 탈회 기준은 탈회 후 개월 수">
          <input type="number" inputMode="numeric" name="reissueBlockMonths" defaultValue={values.reissueBlockMonths} required min={0} max={60} className={input} />
        </Field>
      </div>

      <Field label="메모" hint="응모 여부, 자동이체 등록, 실적 제외 항목 등">
        <textarea name="memo" defaultValue={values.memo} rows={3} maxLength={5000} className={input} />
      </Field>

      <button type="submit" className="w-full rounded-xl bg-accent py-3.5 font-medium text-white active:opacity-90">
        {submitLabel}
      </button>
    </form>
  );
}
