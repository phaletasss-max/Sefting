import Link from "next/link";
import { whatsapp } from "@/content/site";

export function WhatsApp({
  message,
  children,
  outline = false,
}: {
  message: string;
  children: React.ReactNode;
  outline?: boolean;
}) {
  const url = whatsapp(message);
  const style = outline ? "btn btn-outline" : "btn";
  return url ? (
    <a className={style} href={url}>
      {children}
    </a>
  ) : (
    <Link className={style} href="/#contacto">
      {children}
    </Link>
  );
}
