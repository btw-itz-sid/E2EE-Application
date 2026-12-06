import { cn } from '@/lib/cn';

export function CipherChatLogo({
  size = 36,
  showWordmark = false,
  className,
}: {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="CipherChat Logo"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="ccLogoGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#0D9488" />
          </linearGradient>
        </defs>
        {/* Chat Bubble outer path */}
        <path
          d="M20 4C11.163 4 4 10.626 4 18.8C4 22.86 5.772 26.538 8.653 29.218L6.8 35.6L13.68 32.98C15.656 33.385 17.786 33.6 20 33.6C28.837 33.6 36 26.974 36 18.8C36 10.626 28.837 4 20 4Z"
          fill="url(#ccLogoGrad)"
        />
        {/* Inner Security Shield */}
        <path
          d="M20 10.5L26.5 13.1V18.3C26.5 22.4 23.72 25.95 20 27.2C16.28 25.95 13.5 22.4 13.5 18.3V13.1L20 10.5Z"
          fill="#0B0E14"
          fillOpacity="0.92"
        />
        {/* Keyhole / Lock Checkmark */}
        <path
          d="M17.5 18.8L19.2 20.5L22.8 16.9"
          stroke="#34D399"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className="font-bold tracking-tight text-base">CipherChat</span>
          <span className="text-[10px] text-emerald-500 font-medium tracking-wide">
            Private by design
          </span>
        </div>
      )}
    </div>
  );
}
