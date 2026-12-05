import { readFile } from "node:fs/promises";
import path from "node:path";

const IMAGE_DIR = process.env.CARD_IMAGE_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), "data/card-images");
const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

// 수집기가 저장한 카드 이미지를 내려준다. 파일 이름은 "{카드 ID}.{확장자}"만 허용한다.
export async function GET(_req: Request, ctx: RouteContext<"/card-images/[file]">) {
  const { file } = await ctx.params;
  if (!/^[\w-]+\.(png|jpe?g|webp|gif)$/i.test(file)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    // 이미지는 실행 중에 수집기가 넣는 외부 폴더라 빌드 추적에서 뺀다.
    const body = await readFile(path.join(/*turbopackIgnore: true*/ IMAGE_DIR, file));
    return new Response(body, {
      headers: {
        "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
