import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/cn";

/** Kelas dasar input. Border 3:1 terhadap latar agar batas kolom terlihat (WCAG 1.4.11). */
export const inputClass =
  "block w-full rounded-xl border border-[#7d8d82] bg-white px-4 py-3 text-base text-ink placeholder:text-muted/80 transition-colors hover:border-leaf focus-visible:border-leaf focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-leaf aria-[invalid=true]:border-[#a1301f] aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-[#a1301f] disabled:cursor-not-allowed disabled:bg-mist";

export type ControlProps = {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  "aria-required"?: true;
};

export function Field({
  id,
  label,
  hint,
  error,
  required,
  optional,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  className?: string;
  children: (props: ControlProps) => React.ReactNode;
}) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[0.95rem] font-semibold text-ink">
        {label}
        {required && (
          <span aria-hidden className="text-[#a1301f]">
            {" "}
            *
          </span>
        )}
        {optional && <span className="font-normal text-muted"> (opsional)</span>}
      </label>
      {hint && (
        <p id={hintId} className="mb-2 text-sm text-muted">
          {hint}
        </p>
      )}
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy,
        "aria-required": required ? true : undefined,
      })}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-[#a1301f]">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function Checkbox({
  id,
  checked,
  onChange,
  error,
  children,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  error?: string;
  children: React.ReactNode;
}) {
  const errorId = `${id}-error`;
  return (
    <div>
      <label
        htmlFor={id}
        className={cn(
          "flex cursor-pointer items-start gap-3 rounded-xl border bg-white p-4 text-[0.95rem] leading-relaxed transition-colors hover:border-leaf",
          error ? "border-[#a1301f]" : "border-[#7d8d82]",
          checked && "border-leaf bg-moss/50",
        )}
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="mt-1 size-5 shrink-0 accent-[#176b45]"
        />
        <span>{children}</span>
      </label>
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}
