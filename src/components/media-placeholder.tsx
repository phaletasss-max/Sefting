import Image from "next/image";
import { site } from "@/content/site";

export function MediaPlaceholder({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`media-placeholder ${className}`}>
      <Image
        src={site.logo}
        alt=""
        width={64}
        height={64}
        className="rounded-md opacity-40 grayscale"
      />
    </div>
  );
}
