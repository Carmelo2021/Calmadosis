import type { PillColor, PillShape } from '../types/pillbox';

interface PillVisualProps {
  shape: PillShape;
  color: PillColor;
  size?: 'sm' | 'md' | 'lg' | 'xl';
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
  sm: { box: 'h-10 w-10 rounded-xl border', svg: 26, stroke: 2.8 },
  md: { box: 'h-14 w-14 rounded-2xl border-2', svg: 36, stroke: 3 },
  lg: { box: 'h-20 w-20 rounded-3xl border-2', svg: 50, stroke: 3.1 },
  xl: { box: 'h-24 w-24 sm:h-28 sm:w-28 rounded-3xl border-2', svg: 66, stroke: 3.3 },
};

export function PillVisual({ shape, color, size = 'md' }: PillVisualProps) {
  const palette = COLOR_MAP[color] ?? COLOR_MAP.teal;
  const dims = SIZE_MAP[size];

  return (
    <div
      className={`${dims.box} flex shrink-0 items-center justify-center`}
      style={{ backgroundColor: palette.bg, borderColor: `${palette.stroke}40` }}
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
            <circle
              cx="24"
              cy="24"
              r="16"
              fill={palette.secondary}
              stroke={palette.stroke}
              strokeWidth={dims.stroke}
            />
            <line
              x1="12"
              y1="24"
              x2="36"
              y2="24"
              stroke={palette.stroke}
              strokeWidth={dims.stroke * 0.9}
              strokeLinecap="round"
            />
            <circle cx="18.5" cy="17.5" r="2.6" fill="#FFFFFF" opacity="0.85" />
          </>
        )}

        {shape === 'oval' && (
          <>
            <rect
              x="6"
              y="13"
              width="36"
              height="22"
              rx="11"
              fill={palette.secondary}
              stroke={palette.stroke}
              strokeWidth={dims.stroke}
            />
            <line
              x1="24"
              y1="14.5"
              x2="24"
              y2="33.5"
              stroke={palette.stroke}
              strokeWidth={dims.stroke * 0.9}
              strokeLinecap="round"
            />
            <line
              x1="12.5"
              y1="19.5"
              x2="19"
              y2="19.5"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinecap="round"
              opacity="0.85"
            />
          </>
        )}

        {shape === 'capsule' && (
          <g transform="rotate(-32 24 24)">
            <rect
              x="7"
              y="14"
              width="34"
              height="20"
              rx="10"
              fill={palette.secondary}
              stroke={palette.stroke}
              strokeWidth={dims.stroke}
            />
            <path
              d="M24 14H31C36.5228 14 41 18.4772 41 24C41 29.5228 36.5228 34 31 34H24V14Z"
              fill={palette.primary}
            />
            <rect
              x="7"
              y="14"
              width="34"
              height="20"
              rx="10"
              stroke={palette.stroke}
              strokeWidth={dims.stroke}
            />
            <line
              x1="13"
              y1="20"
              x2="19.5"
              y2="20"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity="0.9"
            />
          </g>
        )}

        {shape === 'drops' && (
          <>
            <path
              d="M24 7C24 7 11 21 11 29.5C11 36.6 16.8 42 24 42C31.2 42 37 36.6 37 29.5C37 21 24 7 24 7Z"
              fill={palette.secondary}
              stroke={palette.stroke}
              strokeWidth={dims.stroke}
              strokeLinejoin="round"
            />
            <path
              d="M18 29.5C18 32.8 20.6 35.5 24 35.7"
              stroke={palette.primary}
              strokeWidth={dims.stroke}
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
