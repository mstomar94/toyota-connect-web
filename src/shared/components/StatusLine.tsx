/** Status values are returned data or explicit unavailable text, with no optimistic success indicator. */
export function StatusLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="status-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
