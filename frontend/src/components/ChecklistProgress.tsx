interface ChecklistProgressProps {
  done: number;
  review: number;
  total: number;
  compact?: boolean;
  className?: string;
}

export function ChecklistProgress({ done, review, total, compact = false, className = "" }: ChecklistProgressProps) {
  const started = done + review;
  const label = `${done} complete, ${review} to review, ${total - started} missing`;
  const color = review ? "text-amber" : done ? "text-green-deep" : "text-muted";
  const background = review ? "bg-amber-soft" : done ? "bg-green-soft" : "bg-well";
  return (
    <span className={`${compact ? `rounded-full px-2 py-1 ${background}` : "block"} ${color} ${className}`} title={label}>
      <span className="sr-only">{label}</span>
      <span className="block text-xs font-medium tabular-nums" aria-hidden="true">{started}/{total}</span>
      {!compact && total > 0 && (
        <span className="mt-0.5 flex h-1 overflow-hidden rounded-full bg-well" aria-hidden="true">
          <span className="h-full bg-green" style={{ width: `${100 * done / total}%` }} />
          <span className="h-full bg-amber-icon" style={{ width: `${100 * review / total}%` }} />
        </span>
      )}
    </span>
  );
}
