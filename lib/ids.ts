import { randomUUID, randomBytes, createHash } from "crypto";

export function newId(): string {
  return randomUUID();
}

const ALPHA = "abcdefghjkmnpqrstuvwxyz23456789";
export function shortId(len = 6): string {
  const bytes = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHA[bytes[i] % ALPHA.length];
  return s;
}

export function sha256(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Reply token for an invitation: inv-{inviteId sanitised}.{runShortId} */
export function replyToken(inviteId: string, runShortId: string): string {
  const id = inviteId.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "x";
  return `inv-${id}.${runShortId}`;
}
