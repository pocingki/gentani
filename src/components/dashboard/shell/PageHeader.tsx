export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-extrabold text-forest sm:text-3xl">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-[0.95rem] text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}
