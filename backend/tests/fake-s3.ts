// SERVER S3 TIRUAN untuk tes (BUKAN MinIO, BUKAN Biznet). Memverifikasi tanda tangan AWS SigV4 secara mandiri (canonical request,
// string-to-sign, kunci turunan, region di scope), Content-MD5, hash payload; mendukung path-style dan virtual-hosted; dapat
// mensimulasikan penyedia yang menolak header checksum CRC32, galat 5xx, dan respons lambat. Data hanya di memori.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type FakeS3Opts = { accessKeyId: string; secretAccessKey: string; region: string; bucket: string; rejectChecksumHeaders?: boolean; versioning?: "Enabled" | "Suspended" | "Off" | "unsupported" };
type Obj = { body: Buffer; meta: Record<string, string> };
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const hmac = (k: Buffer | string, s: string) => createHmac("sha256", k).update(s).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export async function startFakeS3(o: FakeS3Opts) {
  const objects = new Map<string, Obj>();
  const requests: { method: string; host: string; path: string; headers: Record<string, string | string[] | undefined> }[] = [];
  const ctl = { failNext: 0, failStatus: 503, delayMs: 0, signatureFailures: 0 };
  const xml = (res: ServerResponse, status: number, code: string, msg = code) => { res.writeHead(status, { "content-type": "application/xml" }); res.end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${msg}</Message></Error>`); };

  function verifySig(req: IncomingMessage, rawPath: string, rawQuery: string, body: Buffer): { status: number; code: string } | null {
    const auth = req.headers.authorization ?? "";
    const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([a-z0-9;-]+), ?Signature=([0-9a-f]{64})$/.exec(auth);
    if (!m) return { status: 403, code: "AccessDenied" };
    const [, ak, date, region, signed, sig] = m as unknown as [string, string, string, string, string, string];
    if (ak !== o.accessKeyId) return { status: 403, code: "InvalidAccessKeyId" };
    if (region !== o.region) return { status: 400, code: "AuthorizationHeaderMalformed" };
    const amzDate = String(req.headers["x-amz-date"] ?? ""); if (!amzDate.startsWith(date)) return { status: 403, code: "SignatureDoesNotMatch" };
    const payloadHash = String(req.headers["x-amz-content-sha256"] ?? "");
    if (/^[0-9a-f]{64}$/.test(payloadHash) && payloadHash !== sha(body)) return { status: 400, code: "XAmzContentSHA256Mismatch" };
    if (!/^[0-9a-f]{64}$/.test(payloadHash) && payloadHash !== "UNSIGNED-PAYLOAD") return { status: 400, code: "NotImplemented" }; // mis. STREAMING-*-TRAILER
    const query = rawQuery ? rawQuery.split("&").map((p) => { const i = p.indexOf("="); const k = decodeURIComponent(i < 0 ? p : p.slice(0, i)); const v = i < 0 ? "" : decodeURIComponent(p.slice(i + 1)); return [enc(k), enc(v)] as const; })
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&") : "";
    const names = signed.split(";");
    const headers = names.map((n) => { const v = req.headers[n]; return `${n}:${(Array.isArray(v) ? v.join(",") : String(v ?? "")).trim().replace(/\s+/g, " ")}\n`; }).join("");
    const canonical = [req.method, rawPath, query, headers, signed, payloadHash].join("\n");
    const scope = `${date}/${region}/s3/aws4_request`;
    const sts = ["AWS4-HMAC-SHA256", amzDate, scope, sha(canonical)].join("\n");
    const key = hmac(hmac(hmac(hmac(`AWS4${o.secretAccessKey}`, date), region), "s3"), "aws4_request");
    const want = createHmac("sha256", key).update(sts).digest();
    if (!timingSafeEqual(want, Buffer.from(sig, "hex"))) { ctl.signatureFailures++; return { status: 403, code: "SignatureDoesNotMatch" }; }
    return null;
  }

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer); const body = Buffer.concat(chunks);
    const [rawPath = "/", rawQuery = ""] = (req.url ?? "/").split("?");
    const host = String(req.headers.host ?? "");
    requests.push({ method: req.method!, host, path: req.url!, headers: { ...req.headers } });
    if (ctl.delayMs) await new Promise((r) => setTimeout(r, ctl.delayMs));
    if (ctl.failNext > 0) { ctl.failNext--; return xml(res, ctl.failStatus, "ServiceUnavailable", "simulasi gangguan penyedia"); }
    const bad = verifySig(req, rawPath, rawQuery, body); if (bad) return xml(res, bad.status, bad.code);
    if (o.rejectChecksumHeaders && (Object.keys(req.headers).some((h) => h.startsWith("x-amz-checksum-") || h === "x-amz-sdk-checksum-algorithm" || h === "x-amz-trailer") || /aws-chunked/.test(String(req.headers["content-encoding"] ?? "")))) {
      return xml(res, 400, "InvalidArgument", "checksum tidak didukung (simulasi penyedia S3-compatible)");
    }
    let bucket: string, key: string;
    if (host.startsWith(`${o.bucket}.`)) { bucket = o.bucket; key = decodeURIComponent(rawPath.slice(1)); }
    else { const parts = rawPath.split("/"); bucket = decodeURIComponent(parts[1] ?? ""); key = decodeURIComponent(parts.slice(2).join("/")); }
    if (bucket !== o.bucket) return req.method === "HEAD" ? (res.writeHead(404), res.end()) : xml(res, 404, "NoSuchBucket");
    if (!key) {
      if (req.method === "HEAD") { res.writeHead(200); return res.end(); }
      if (req.method === "GET" && new URLSearchParams(rawQuery).has("versioning")) {
        if (o.versioning === "unsupported") return xml(res, 501, "NotImplemented");
        res.writeHead(200, { "content-type": "application/xml" });
        return res.end(`<?xml version="1.0" encoding="UTF-8"?><VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${o.versioning && o.versioning !== "Off" ? `<Status>${o.versioning}</Status>` : ""}</VersioningConfiguration>`);
      }
      return xml(res, 400, "InvalidRequest");
    }
    const metaHeaders = (ob: Obj) => Object.fromEntries(Object.entries(ob.meta).map(([k, v]) => [`x-amz-meta-${k}`, v]));
    if (req.method === "PUT") {
      const md5 = req.headers["content-md5"]; if (md5 && createHash("md5").update(body).digest("base64") !== md5) return xml(res, 400, "BadDigest");
      const meta = Object.fromEntries(Object.entries(req.headers).filter(([h]) => h.startsWith("x-amz-meta-")).map(([h, v]) => [h.slice(11), String(v)]));
      objects.set(key, { body, meta }); res.writeHead(200, { etag: `"${createHash("md5").update(body).digest("hex")}"` }); return res.end();
    }
    const ob = objects.get(key);
    if (req.method === "GET") { if (!ob) return xml(res, 404, "NoSuchKey"); res.writeHead(200, { "content-length": ob.body.length, "content-type": "application/octet-stream", ...metaHeaders(ob) }); return res.end(ob.body); }
    if (req.method === "HEAD") { if (!ob) { res.writeHead(404); return res.end(); } res.writeHead(200, { "content-length": ob.body.length, ...metaHeaders(ob) }); return res.end(); }
    if (req.method === "DELETE") { objects.delete(key); res.writeHead(204); return res.end(); }
    return xml(res, 405, "MethodNotAllowed");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    endpoint: `http://127.0.0.1:${port}`, port, objects, requests, ctl,
    close: () => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
  };
}
export type FakeS3 = Awaited<ReturnType<typeof startFakeS3>>;
