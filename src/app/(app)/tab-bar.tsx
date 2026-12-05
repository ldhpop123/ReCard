"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  {
    href: "/events",
    label: "이벤트",
    icon: (
      <path d="M4 8h16v12H4zM2 4h20v4H2zM12 4v16M12 4c-1.5-2.5-5-2.5-5 0M12 4c1.5-2.5 5-2.5 5 0" />
    ),
  },
  {
    href: "/cards",
    label: "내 카드",
    icon: <path d="M3 6h18v12H3zM3 10h18M7 15h4" />,
  },
] as const;

export function TabBar() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-neutral-100 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-2xl">
        {TABS.map((t) => {
          const active = pathname.startsWith(t.href);
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                className={`flex flex-col items-center gap-1 py-2.5 text-[11px] ${active ? "text-neutral-900" : "text-neutral-400"}`}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2 : 1.6} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
                  {t.icon}
                </svg>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
