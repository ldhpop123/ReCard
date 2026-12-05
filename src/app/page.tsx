"use client";

import { authClient } from "@/lib/auth-client";

export default function Home() {
  const { data: session, isPending } = authClient.useSession();

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">RE:card</h1>
      {isPending ? null : session ? (
        <div className="flex flex-col gap-3">
          <p>{session.user.name}님, 로그인됐습니다.</p>
          <button
            className="rounded-lg border px-4 py-3"
            onClick={() => authClient.signOut()}
          >
            로그아웃
          </button>
        </div>
      ) : (
        <button
          className="rounded-lg border px-4 py-3"
          onClick={() =>
            authClient.signIn.social({ provider: "google", callbackURL: "/" })
          }
        >
          Google로 시작하기
        </button>
      )}
    </main>
  );
}
