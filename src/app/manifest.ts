import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RE:card",
    short_name: "RE:card",
    description: "신규 카드 발급 이벤트의 순이익과 마감일을 챙기는 앱",
    start_url: "/",
    display: "standalone",
    background_color: "#e9e9ec",
    theme_color: "#ffffff",
    lang: "ko",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
