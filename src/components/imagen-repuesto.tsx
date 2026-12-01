import Image from "next/image";
import { MediaPlaceholder } from "./media-placeholder";

export function ProductImage({
  slug,
  name,
  hasPhoto,
}: {
  slug: string;
  name: string;
  hasPhoto: boolean;
}) {
  return hasPhoto ? (
    <Image
      src={`/media/productos/${slug}.webp`}
      alt={name}
      width={480}
      height={300}
      sizes="(max-width:640px) 100vw, (max-width:1024px) 50vw, 33vw"
      className="aspect-[8/5] w-full object-cover"
    />
  ) : (
    <MediaPlaceholder className="aspect-[8/5] !rounded-none !border-0" />
  );
}
