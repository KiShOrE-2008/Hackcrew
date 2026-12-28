import React from 'react';
import { qrCode } from '@/lib/qr';

/** A QR code, always dark on white with its empty border: many scanners cannot read inverted ones */
export const QrCode: React.FC<{ text: string; label: string; className?: string }> = ({ text, label, className = '' }) => {
  const rows = qrCode(text);
  const size = rows.length + 8;
  const path = rows.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join('');
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
};
