/** Kunci idempotensi untuk pendaftaran: retry dengan data yang sama memakai kunci yang sama. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Pembuat kunci: kunci baru hanya bila isi permintaan berubah (signature berbeda). */
export function createKeyHolder(make: () => string = newIdempotencyKey) {
  let sig = "";
  let key = "";
  return (signature: string) => {
    if (signature !== sig || key === "") { sig = signature; key = make(); }
    return key;
  };
}
