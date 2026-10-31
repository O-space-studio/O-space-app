/** The ö mark. Takes the current text colour. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 50 70"
      fill="currentColor"
      className={className}
    >
      <circle cx="13" cy="8" r="7" />
      <circle cx="37" cy="8" r="7" />
      <path
        fillRule="evenodd"
        d="M25 21a24 24 0 1 1 0 48a24 24 0 1 1 0-48zm0 15a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"
      />
    </svg>
  );
}
