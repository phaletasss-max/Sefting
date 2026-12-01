import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { passwordSchema } from "./schema";

export async function acceptablePassword(password: string) {
  if (!passwordSchema.safeParse(password).success) return false;
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const response = await fetch(
      "https://api.pwnedpasswords.com/range/" + hash.slice(0, 5),
      {
        headers: { "Add-Padding": "true" },
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      },
    );
    if (!response.ok) return false;
    return !(await response.text())
      .split(/\r?\n/)
      .some(
        (line) =>
          line.startsWith(hash.slice(5) + ":") &&
          Number(line.split(":")[1]) > 0,
      );
  } catch {
    return false;
  }
}
export function temporaryPassword() {
  const seed = randomBytes(24).toString("base64url");
  return seed + "aA9!" + randomInt(10);
}
