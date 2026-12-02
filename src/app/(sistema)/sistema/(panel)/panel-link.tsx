"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function PanelLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const active =
    href === "/sistema"
      ? path === href
      : path === href || path.startsWith(href + "/");
  return (
    <Link href={href} aria-current={active ? "page" : undefined}>
      {children}
    </Link>
  );
}
