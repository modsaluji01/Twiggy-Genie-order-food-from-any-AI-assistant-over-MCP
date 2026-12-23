interface StatusBadgeProps {
  label: string;
}

export function StatusBadge({ label }: StatusBadgeProps) {
  return (
    <span className="nav-pill" role="status">
      <span className="status-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
