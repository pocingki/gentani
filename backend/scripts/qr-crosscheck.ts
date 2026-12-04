// Menghasilkan kasus uji QR (JSON Lines) untuk scripts/qr-crosscheck.py. Rahasia ACAK sintetis, bukan rahasia nyata.
import { randomBytes } from "node:crypto";
import { encodeQr } from "../src/qr";
import { base32Encode, MFA_ISSUER } from "../src/mfa";

const cases: string[] = ["HELLO", "https://example.invalid/", "a".repeat(40), "Z".repeat(120), "x".repeat(300), "é ünïcode ✓"];
for (const email of ["a@t.id", "approver.sintetis@contoh.invalid", "nama.sangat.panjang.sekali.untuk.uji@subdomain.contoh.invalid"]) {
  for (let i = 0; i < 4; i++) {
    const s = base32Encode(randomBytes(20));
    cases.push(`otpauth://totp/${encodeURIComponent(`${MFA_ISSUER}:${email}`)}?secret=${s}&issuer=${encodeURIComponent(MFA_ISSUER)}&algorithm=SHA1&digits=6&period=30`);
  }
}
for (const text of cases) {
  const q = encodeQr(text);
  console.log(JSON.stringify({ text, version: q.version, mask: q.mask, size: q.size, rows: q.modules.map((r) => r.map((v) => (v ? "1" : "0")).join("")) }));
}
