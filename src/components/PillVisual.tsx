import type { PillColor, PillShape } from '../types/pillbox';

interface PillVisualProps {
  shape: PillShape;
  color: PillColor;
  size?: 'sm' | 'md' | 'lg';
}

const COLOR_MAP: Record<PillColor, { primary: string; secondary: string; bg: string; stroke: string }> = {
  teal: {
    primary: '#0F766E',
    secondary: '#99F6E4',
    bg: '#F0FDFA',
    stroke: '#115E59',
  },
  sky: {
    primary: '#0369A1',
    secondary: '#BAE6FD',
    bg: '#F0F9FF',
    stroke: '#075985',
  },
  amber: {
    primary: '#D97706',
    secondary: '#FDE68A',
    bg: '#FFFBEB',
    stroke: '#B45309',
  },
  rose: {
    primary: '#BE123C',
    secondary: '#FECDD3',
    bg: '#FFF1F2',
    stroke: '#9F1239',
  },
  slate: {
    primary: '#475569',
    secondary: '#E2E8F0',
    bg: '#F8FAFC',
    stroke: '#334155',
  },
  emerald: {
    primary: '#15803D',
    secondary: '#BBF7D0',
    bg: '#F0FDF4',
    stroke: '#166534',
  },
};

const SIZE_MAP = {
  sm: { box: 'h-10 w-10 rounded-xl', svg: 24 },
  md: { box: 'h-12 w-12 rounded-2xl', svg: 28 },
  lg: { box: 'h-20 w-20 rounded-3xl', svg: 46 },
};

export function PillVisual({ shape, color, size = 'md' }: PillVisualProps) {
  const palette = COLOR_MAP[color] ?? COLOR_MAP.teal;
  const dims = SIZE_MAP[size];

  return (
    <div
      className={`${dims.box} flex shrink-0 items-center justify-center border border-slate-200/80`}
      style={{ backgroundColor: palette.bg }}
      aria-hidden="true"
    >
      <svg
        width={dims.svg}
        height={dims.svg}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {shape === 'round' && (
          <>
            <circle cx="24" cy="24" r="15" fill={palette.secondary} stroke={palette.stroke} strokeWidth="2.5" />
            <line
              x1="13"
              y1="24"
              x2="35"
              y2="24"
              stroke={palette.stroke}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="19" cy="18" r="2.2" fill="#FFFFFF" opacity="0.7" />
          </>
        )}

        {shape === 'oval' && (
          <>
            <rect
              x="7"
              y="14"
              width="34"
              height="20"
              rx="10"
              fill={palette.secondary}
              stroke={palette.stroke}
              strokeWidth="2.5"
            />
            <line
              x1="24"
              y1="15.5"
              x2="24"
              y2="32.5"
              stroke={palette.stroke}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <line
              x1="13"
              y1="20"
              x2="19"
              y2="20"
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
              opacity="0.75"
            />
          </>
        )}

        {shape === 'capsule' && (
          <g transform="rotate(-32 24 24)">
            <rect
              x="8"
              y="15"
              width="32"
              height="18"
              rx="9"
              fill={palette.secondary}
              stroke={palette.stroke}
              strokeWidth="2.5"
            />
            <path
              d="M24 15H31C35.9706 15 40 19.0294 40 24C40 28.9706 35.9706 33 31 33H24V15Z"
              fill={palette.primary}
            />
            <rect
              x="8"
              y="15"
              width="32"
              height="18"
              rx="9"
              stroke={palette.stroke}
              strokeWidth="2.5"
            />
            <line
              x1="14"
              y1="20"
              x2="20"
              y2="20"
              stroke="#FFFFFF"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.8"
            />
          </g>
        )}

        {shape === 'drops' && (
          <>
            <path
              d="M24 8C24 8 12 21.5 12 29.5C12 36.1274 17.3726 41 24 41C30.6274 41 36 36.1274 36 29.5C36 21.5 24 8 24 8Z"
              fill={palette.secondary}
              stroke={palette.stroke}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d="M18.5 29.5C18.5 32.5 20.8 35 23.8 35.2"
              stroke={palette.primary}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    </div>
  );
}

export const PILL_SHAPE_OPTIONS: { value: PillShape; label: string }[] = [
  { value: 'round', label: 'Pastilla redonda' },
  { value: 'oval', label: 'Comprimido ovalado' },
  { value: 'capsule', label: 'Cápsula' },
  { value: 'drops', label: 'Gotas / Jarabe' },
];

export const PILL_COLOR_OPTIONS: { value: PillColor; label: string; swatch: string }[] = [
  { value: 'teal', label: 'Verde agua', swatch: '#0F766E' },
  { value: 'sky', label: 'Celeste', swatch: '#0369A1' },
  { value: 'amber', label: 'Ámbar', swatch: '#D97706' },
  { value: 'rose', label: 'Rosa coral', swatch: '#BE123C' },
  { value: 'emerald', label: 'Verde suave', swatch: '#15803D' },
  { value: 'slate', label: 'Gris perla', swatch: '#475569' },
];
