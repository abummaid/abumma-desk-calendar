import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE_NAME = "abumma_admin_session";
const SESSION_MAX_AGE = 60 * 60 * 8;

export function configuredAdminPassword() {
  return process.env.ABUMMA_ADMIN_PASSWORD;
}

export function createAdminSessionToken(password: string) {
  return createHmac("sha256", password).update("abumma-admin-session-v1").digest("hex");
}

export function isValidAdminPassword(candidate: string, expected: string) {
  const candidateBytes = Buffer.from(candidate);
  const expectedBytes = Buffer.from(expected);
  return candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
}

export function isValidAdminSession(token: string | undefined, password: string | undefined) {
  if (!token || !password) return false;
  const expected = Buffer.from(createAdminSessionToken(password));
  const provided = Buffer.from(token);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export const adminCookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_MAX_AGE,
};
