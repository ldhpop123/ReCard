import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

// 로그인한 사용자만 볼 수 있는 화면에서 쓴다. 로그인 안 했으면 첫 화면으로 보낸다.
export async function requireSession() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/");
  return session;
}
