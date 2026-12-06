import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/** HMAC signature for permanent art-file links in the order email. */
export function signFileId(fileId: string): string {
  return createHmac("sha256", env.botSecret()).update(`file:${fileId}`).digest("base64url");
}
export function verifyFileSig(fileId: string, sig: string | null): boolean {
  if (!sig) return false;
  const a = Buffer.from(signFileId(fileId));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function fileDownloadUrl(fileId: string): string {
  return `${env.siteUrl()}/api/files/${fileId}/download?sig=${signFileId(fileId)}`;
}
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
