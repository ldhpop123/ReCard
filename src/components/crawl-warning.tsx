import { crawlProblem } from "@/lib/crawl-health";

// 수집이 멈췄거나 실패했을 때 화면 위에 띄우는 경고. 문제가 없으면 아무것도 그리지 않는다.
export async function CrawlWarning() {
  const problem = await crawlProblem();
  if (!problem) return null;
  const strong = problem.level !== "partial";
  return (
    <p
      role="alert"
      className={`mt-4 rounded-2xl px-4 py-3 text-sm ${
        strong ? "bg-accent text-white" : "bg-accent-soft text-accent"
      }`}
    >
      {problem.message}
    </p>
  );
}
