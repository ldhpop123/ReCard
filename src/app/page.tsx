"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export default function Home() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  // 로그인돼 있으면 바로 홈으로 간다.
  useEffect(() => {
    if (session) router.replace("/home");
  }, [session, router]);

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-10 px-6 py-16">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight"><span className="text-accent">RE:</span>card</h1>
        <p className="mt-2 text-neutral-500">신규 카드 캐시백, 놓치지 않게.</p>
      </div>
      {isPending || session ? null : (
        <button
          className="rounded-xl bg-accent px-4 py-3.5 font-medium text-white active:opacity-90"
          onClick={() => authClient.signIn.social({ provider: "google", callbackURL: "/home" })}
        >
          Google로 시작하기
        </button>
      )}
    </main>
  );
}
