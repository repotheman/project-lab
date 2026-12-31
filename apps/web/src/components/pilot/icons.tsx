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
      <rect width="32" height="32" rx="8" fill="#111111" />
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

export function LayoutDashboardIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="3" y="3" width="6" height="6" rx="1.2" />
      <rect x="11" y="3" width="6" height="6" rx="1.2" />
      <rect x="3" y="11" width="6" height="6" rx="1.2" />
      <rect x="11" y="11" width="6" height="6" rx="1.2" />
    </svg>
  );
}

export function ClipboardListIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="4" y="4" width="12" height="13.5" rx="1.5" />
      <path d="M7.5 4V2.8h5V4M7 9h6M7 12.2h6M7 15h3.5" />
    </svg>
  );
}

export function ReceiptIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M4.5 3h11v14l-2-1.4-2 1.4-1.5-1.4-1.5 1.4-2-1.4-2 1.4V3Z" />
      <path d="M7.2 7.5h5.6M7.2 10.5h3.8" />
    </svg>
  );
}

export function FlaskIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M7.5 3h5M8.5 3v4.8L4.2 15.2A1.4 1.4 0 0 0 5.4 17h9.2a1.4 1.4 0 0 0 1.2-1.8L11.5 7.8V3" />
      <path d="M6.3 12.5h7.4" />
    </svg>
  );
}

export function BarcodeIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M3.5 5v10M6 5v10M8.5 5v10M11.5 5v10M14 5v10M16.5 5v10" />
    </svg>
  );
}

export function CheckSquareIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="3.5" y="3.5" width="13" height="13" rx="2" />
      <path d="m7 10.2 2 2 4-4.2" />
    </svg>
  );
}

export function UsersIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="8" cy="7" r="2.6" />
      <path d="M3.2 16c.5-2.6 2.3-4 4.8-4s4.3 1.4 4.8 4" />
      <path d="M13 5.2a2.4 2.4 0 0 1 0 4.4M14.8 12.2c1.2.6 2 1.9 2.2 3.8" />
    </svg>
  );
}

export function LayersIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m10 3.2 7 3.8-7 3.8-7-3.8 7-3.8Z" />
      <path d="m3 10.4 7 3.8 7-3.8M3 13.8l7 3.8 7-3.8" />
    </svg>
  );
}

export function HistoryIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M3.8 10a6.2 6.2 0 1 0 1.8-4.4L3.5 7.7" />
      <path d="M3.5 4.2v3.5H7M10 6.8V10l2.4 1.6" />
    </svg>
  );
}

export function ServerIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="3.5" y="3.5" width="13" height="5.2" rx="1.2" />
      <rect x="3.5" y="11.3" width="13" height="5.2" rx="1.2" />
      <path d="M6.5 6.1h.01M6.5 13.9h.01" />
    </svg>
  );
}

export function DatabaseIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <ellipse cx="10" cy="5.2" rx="6" ry="2.4" />
      <path d="M4 5.2v9.6c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4V5.2" />
      <path d="M4 10c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4" />
    </svg>
  );
}

export function MenuIcon({ size = 17, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
    </svg>
  );
}

export function PanelLeftIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="3" y="3.5" width="14" height="13" rx="2" />
      <path d="M7.8 3.5v13" />
    </svg>
  );
}

export function ChevronDownIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m5.5 7.5 4.5 4.5 4.5-4.5" />
    </svg>
  );
}

export function ChevronRightIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m7.5 5.5 4.5 4.5-4.5 4.5" />
    </svg>
  );
}

export function LogOutIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M8 3.5H4.5a1.5 1.5 0 0 0-1.5 1.5v10a1.5 1.5 0 0 0 1.5 1.5H8" />
      <path d="M12.5 6.5 16 10l-3.5 3.5M16 10H7.5" />
    </svg>
  );
}

export function RefreshIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M16 10a6 6 0 1 1-1.7-4.2L16 7.5" />
      <path d="M16 4v3.5h-3.5" />
    </svg>
  );
}

export function ArrowRightIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M4.5 10h11M11 5.5 15.5 10 11 14.5" />
    </svg>
  );
}

export function SunIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="10" cy="10" r="3.4" />
      <path d="M10 2.8v1.6M10 15.6v1.6M2.8 10h1.6M15.6 10h1.6M4.9 4.9l1.1 1.1M14 14l1.1 1.1M15.1 4.9 14 6M6 14l-1.1 1.1" />
    </svg>
  );
}

export function MoonIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M16.2 11.9A6.6 6.6 0 1 1 8.1 3.8a5.2 5.2 0 0 0 8.1 8.1Z" />
    </svg>
  );
}

export function MonitorIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="2.8" y="3.5" width="14.4" height="9.8" rx="1.6" />
      <path d="M7.2 16.5h5.6M10 13.3v3.2" />
    </svg>
  );
}

export function PhoneIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M13.8 12.6v1.8a1.4 1.4 0 0 1-1.5 1.4 13.8 13.8 0 0 1-6-2.1 13.5 13.5 0 0 1-4.2-4.2 13.8 13.8 0 0 1-2.1-6A1.4 1.4 0 0 1 1.4 2h1.8a1.4 1.4 0 0 1 1.4 1.2c.1.7.3 1.4.5 2a1.4 1.4 0 0 1-.3 1.5l-.8.8a11 11 0 0 0 4.2 4.2l.8-.8a1.4 1.4 0 0 1 1.5-.3c.6.2 1.3.4 2 .5a1.4 1.4 0 0 1 1.3 1.5Z" transform="translate(2 2) scale(0.92)" />
    </svg>
  );
}

export function SwapIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M4 7h12m0 0-3-3m3 3-3 3M16 13H4m0 0 3-3m-3 3 3 3" />
    </svg>
  );
}
