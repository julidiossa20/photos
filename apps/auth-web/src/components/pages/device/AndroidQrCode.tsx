import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** SVG path with one square per dark module of the QR code. */
export function qrPath(text: string) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = '';
  for (let row = 0; row < size; row += 1)
    for (let column = 0; column < size; column += 1)
      if (qr.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
  return { size, path };
}

/** Absolute download URL for the QR code; undefined inside the app shell. */
export function shareableUrl(url: string, base?: string | null) {
  try {
    const absolute = new URL(url, base ?? window.location.href);
    return absolute.hostname === 'localhost' ? undefined : absolute.href;
  } catch {
    return undefined;
  }
}

/** QR code to open a download link from a phone camera. */
export function AndroidQrCode({ url, label }: { url: string; label: string }) {
  const { size, path } = useMemo(() => qrPath(url), [url]);
  const margin = 4;
  const box = size + margin * 2;
  return (
    <figure className="auth-android-qr">
      <svg
        role="img"
        aria-label={label}
        viewBox={`${-margin} ${-margin} ${box} ${box}`}
        shapeRendering="crispEdges"
      >
        <rect x={-margin} y={-margin} width={box} height={box} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}
