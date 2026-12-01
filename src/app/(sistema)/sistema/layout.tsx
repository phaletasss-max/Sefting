import type { Metadata } from "next";
import "./sistema.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { default: "Panel interno", template: "%s | Sefting" },
  robots: { index: false, follow: false },
};
export default function InternalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="erp">{children}</div>;
}
