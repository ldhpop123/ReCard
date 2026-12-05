import { Suspense } from "react";
import { TabBar } from "./tab-bar";

// 로그인 후 화면 공통: 하단 탭이 내용을 가리지 않게 아래 여백을 둔다.
// 탭바는 현재 주소(usePathname)를 읽으므로 Suspense 안에 둔다.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <div className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))]">{children}</div>
      <Suspense>
        <TabBar />
      </Suspense>
    </>
  );
}
