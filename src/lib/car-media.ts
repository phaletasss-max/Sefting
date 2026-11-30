import { existsSync } from "node:fs";
import { join } from "node:path";

export function carMedia() {
  const directory = join(process.cwd(), "public", "media", "hero");
  if (existsSync(join(directory, "auto.avif"))) return "/media/hero/auto.avif";
  if (existsSync(join(directory, "auto.webp"))) return "/media/hero/auto.webp";
  return "/media/hero/auto.svg";
}
