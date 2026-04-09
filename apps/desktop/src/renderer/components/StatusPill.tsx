interface StatusPillProps {
  label: string;
  active?: boolean;
}

export function StatusPill({ label, active = true }: StatusPillProps) {
  return <span className={`status-pill ${active ? "active" : "inactive"}`}>{label}</span>;
}
