// 카드 이미지 썸네일. 이미지가 없으면 카드 모양의 회색 틀.
export function CardThumb({ path, size = "md" }: { path: string | null | undefined; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "h-24 w-24" : size === "sm" ? "h-12 w-12" : "h-16 w-16";
  if (!path) {
    return (
      <div className={`${box} flex shrink-0 items-center justify-center`}>
        <div className="h-[70%] w-[46%] rounded-md bg-neutral-200" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/card-images/${path}`} alt="" className={`${box} shrink-0 object-contain`} loading="lazy" />
  );
}
