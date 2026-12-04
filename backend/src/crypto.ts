import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";

export const uuid = () => randomUUID();
export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
export const hmac = (key: Buffer, s: string) => createHmac("sha256", key).update(s).digest("hex");

export function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((res, rej) => scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(`scrypt$${salt.toString("hex")}$${k.toString("hex")}`))));
}
export function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, s, h] = stored.split("$");
  if (alg !== "scrypt" || !s || !h) return Promise.resolve(false);
  return new Promise((res, rej) => scrypt(pw, Buffer.from(s, "hex"), 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(timingSafeEqual(k, Buffer.from(h, "hex"))))));
}
/** AES-256-GCM. Format: v1.<iv>.<tag>.<ciphertext> (base64url). */
export function encrypt(key: Buffer, plain: string): string {
  const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}
export function decrypt(key: Buffer, enc: string): string {
  const [v, iv, tag, ct] = enc.split(".");
  if (v !== "v1") throw new Error("format enkripsi tidak dikenal");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url")); d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}
export const newToken = () => randomBytes(32).toString("base64url");

/** URL bertanda tangan berumur pendek untuk unduhan berkas. */
export function signUrlParams(key: Buffer, id: string, exp: number) { return hmac(key, `file:${id}:${exp}`); }
export function verifySigned(key: Buffer, id: string, exp: number, sig: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!Number.isFinite(exp) || exp < nowSec) return false;
  const want = Buffer.from(signUrlParams(key, id, exp)); const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
export const maskNik = (nik: string) => `${nik.slice(0, 4)}${"*".repeat(Math.max(0, nik.length - 8))}${nik.slice(-4)}`;
