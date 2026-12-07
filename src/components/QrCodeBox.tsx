import { useMemo } from 'react';
import { buildQrSvgPath } from '../utils/qrCode';

interface QrCodeBoxProps {
  value: string;
  label: string;
  size?: number;
}

export function QrCodeBox({ value, label, size = 184 }: QrCodeBoxProps) {
  const qr = useMemo(() => {
    try {
      return buildQrSvgPath(value, 4);
    } catch {
      return null;
    }
  }, [value]);

  if (!qr) return null;

  return (
    <div className="inline-flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${qr.viewBoxSize} ${qr.viewBoxSize}`}
        role="img"
        aria-label={label}
        shapeRendering="crispEdges"
        className="block rounded-lg"
      >
        <rect width={qr.viewBoxSize} height={qr.viewBoxSize} fill="#FFFFFF" />
        <path d={qr.path} fill="#0F172A" />
      </svg>
    </div>
  );
}
