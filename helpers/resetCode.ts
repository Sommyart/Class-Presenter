import { createHmac, randomInt, timingSafeEqual } from "crypto";

export const RESET_CODE_MINUTES = 15;
export const RESET_MAX_ATTEMPTS = 5;

export function newResetCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

// Only a keyed hash of the code is stored, never the code itself.
export function hashResetCode(email: string, code: string): string {
  const secret = process.env.JWT_SECRET || process.env.RESEND_API_KEY || "";
  return createHmac("sha256", secret).update(`${email.toLowerCase()}:${code}`).digest("hex");
}

export function codesMatch(expectedHash: string, email: string, code: string): boolean {
  const a = Buffer.from(expectedHash, "hex");
  const b = Buffer.from(hashResetCode(email, code), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
