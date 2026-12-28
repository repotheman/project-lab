import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

export function LabBuddyMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
    >
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <path
        d="M12 8h8m-6.5 0v6.2L8.2 22.8a1.5 1.5 0 0 0 1.3 2.2h13a1.5 1.5 0 0 0 1.3-2.2l-5.3-8.6V8"
        stroke="var(--lb-mint, #6BFF91)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="13.5" cy="20.5" r="1.4" fill="var(--lb-mint, #6BFF91)" />
      <circle cx="18.2" cy="18.6" r="1" fill="var(--lb-acid, #BFFF04)" />
    </svg>
  );
}

function base(size: number, props: SVGProps<SVGSVGElement>) {
  return {
    'aria-hidden': true as const,
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    ...props,
  };
}

export function SearchIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.2 13.2 3.3 3.3" />
    </svg>
  );
}

export function ArrowLeftIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M12.5 4.5 7 10l5.5 5.5" />
    </svg>
  );
}

export function PlusIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M10 4.2v11.6M4.2 10h11.6" />
    </svg>
  );
}

export function CheckCircleIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="10" cy="10" r="7.2" />
      <path d="m7.2 10.2 2 2 3.8-4.2" />
    </svg>
  );
}

export function AlertTriangleIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M10 3.2 2.8 16h14.4L10 3.2Z" />
      <path d="M10 8v3.6M10 14h.01" />
    </svg>
  );
}

export function InfoIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 9.2V14M10 6.3h.01" />
    </svg>
  );
}

export function EyeIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M2.5 10S5.3 4.8 10 4.8 17.5 10 17.5 10 14.7 15.2 10 15.2 2.5 10 2.5 10Z" />
      <circle cx="10" cy="10" r="2.3" />
    </svg>
  );
}

export function EyeOffIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M3 3l14 14M8.4 8.5a2.3 2.3 0 0 0 3.1 3.1" />
      <path d="M6.2 6.3C4 7.7 2.5 10 2.5 10s2.8 5.2 7.5 5.2c1.4 0 2.7-.4 3.8-1" />
      <path d="M10.1 4.8c4.6 0 7.4 5.2 7.4 5.2a12 12 0 0 1-1.9 2.6" />
    </svg>
  );
}

export function UserIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="10" cy="6.8" r="3" />
      <path d="M4.2 16.4c.7-3 3-4.6 5.8-4.6s5.1 1.6 5.8 4.6" />
    </svg>
  );
}

export function LockIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="4.5" y="9" width="11" height="7.5" rx="2" />
      <path d="M7 9V6.8a3 3 0 0 1 6 0V9" />
    </svg>
  );
}

export function ClockIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 6.2V10l2.6 1.8" />
    </svg>
  );
}

export function CloseIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m5.5 5.5 9 9m0-9-9 9" />
    </svg>
  );
}

export function BuildingIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="4" y="3" width="12" height="14" rx="1.5" />
      <path d="M7.5 6.5h1.2M11.3 6.5h1.2M7.5 10h1.2M11.3 10h1.2M8.8 17v-3h2.4v3" />
    </svg>
  );
}

export function ShieldIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M10 2.8 4 5.4v4.7c0 3.7 2.5 6.2 6 7.3 3.5-1.1 6-3.6 6-7.3V5.4L10 2.8Z" />
      <path d="m7.5 10.1 1.7 1.7 3.4-3.6" />
    </svg>
  );
}

export function FileTextIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M5.5 2.8h6.2L15 6.1v11.1H5.5V2.8Z" />
      <path d="M11.5 2.8v3.5H15M8 10h4.5M8 13h3.2" />
    </svg>
  );
}

export function StethoscopeIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M6 3.5v4a3 3 0 0 0 6 0v-4M9 10.5v2a3.5 3.5 0 0 0 7 0v-1.2" />
      <circle cx="16" cy="9.8" r="1.4" />
    </svg>
  );
}

export function SettingsIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="10" cy="10" r="2.6" />
      <path d="M10 3v1.8M10 15.2V17M3 10h1.8M15.2 10H17M5 5l1.3 1.3M13.7 13.7 15 15M15 5l-1.3 1.3M6.3 13.7 5 15" />
    </svg>
  );
}
