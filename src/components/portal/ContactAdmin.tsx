import { contactEmail, contactHref } from "@/lib/site";

/** "admin GENTANI" bertaut ke email resmi bila dikonfigurasi; tanpa konfigurasi hanya teks (tidak ada tautan mati). */
export function ContactAdmin({ className = "font-semibold underline" }: { className?: string }) {
  if (!contactHref) return <>admin GENTANI</>;
  return <a href={contactHref} className={className}>admin GENTANI ({contactEmail})</a>;
}
