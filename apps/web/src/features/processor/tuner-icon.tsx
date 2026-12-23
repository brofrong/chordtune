/** A tuning fork. */
export function TunerIcon({ className = "size-6" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d="M8 3v7a4 4 0 0 0 8 0V3M12 14v7" />
    </svg>
  );
}
