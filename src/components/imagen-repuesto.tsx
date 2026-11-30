import Image from "next/image";

function categoryIcon(category: string) {
  if (/filtro/i.test(category)) return "▥";
  if (/aceite|refrigerante/i.test(category)) return "◒";
  if (/eléctrico|bujía/i.test(category)) return "ϟ";
  if (/freno/i.test(category)) return "◎";
  if (/suspensión|amortiguador|estabilizador/i.test(category)) return "≋";
  if (/glp/i.test(category)) return "◇";
  return "⚙︎";
}

export function ProductImage({
  slug,
  name,
  category,
  hasPhoto,
}: {
  slug: string;
  name: string;
  category: string;
  hasPhoto: boolean;
}) {
  return hasPhoto ? (
    <Image
      src={`/media/productos/${slug}.webp`}
      alt={name}
      width={480}
      height={300}
      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
      className="aspect-[8/5] w-full object-cover"
    />
  ) : (
    <div
      aria-hidden="true"
      className="flex aspect-[8/5] flex-col items-center justify-center gap-2 bg-linear-to-br from-guinda/35 to-panel text-acento"
    >
      <span className="grid size-14 place-items-center rounded-full border border-current font-mono text-3xl leading-none">
        {categoryIcon(category)}
      </span>
      <span className="text-sm font-medium">{category}</span>
    </div>
  );
}
