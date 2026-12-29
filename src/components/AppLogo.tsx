export function AppLogo({ size = 48 }: { size?: number }) {
  return (
    <div
      className="shrink-0 rounded-2xl flex items-center justify-center shadow-lg shadow-black/30"
      style={{
        width: size,
        height: size,
        backgroundImage: 'linear-gradient(135deg, #f59e0b 0%, #f97316 52%, #ec4899 100%)',
      }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.64)}
        height={Math.round(size * 0.64)}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Open white book */}
        <path
          d="M5 10.5C5 9.12 6.12 8 7.5 8H14C16.21 8 18 9.79 18 12V27.5C18 26.12 16.88 25 15.5 25H7.5C6.12 25 5 23.88 5 22.5V10.5Z"
          fill="#ffffff"
        />
        <path
          d="M31 10.5C31 9.12 29.88 8 28.5 8H22C19.79 8 18 9.79 18 12V27.5C18 26.12 19.12 25 20.5 25H28.5C29.88 25 31 23.88 31 22.5V10.5Z"
          fill="#fff5f0"
        />
        <line x1="18" y1="11.5" x2="18" y2="27" stroke="#f97316" strokeWidth="1.4" />
        {/* Pink tick badge */}
        <circle cx="24.5" cy="16" r="6.2" fill="#ffffff" />
        <path
          d="M21.4 16.1L23.5 18.2L27.7 13.9"
          stroke="#ec4899"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
