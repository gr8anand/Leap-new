import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** scrypt password hash, format: scrypt$N$r$p$salt$hash */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, salt, hash] = stored.split("$");
    if (scheme !== "scrypt" || !salt || !hash) return false;
    const check = scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, "hex");
    if (check.length !== expected.length) return false;
    return timingSafeEqual(check, expected);
  } catch {
    return false;
  }
}
