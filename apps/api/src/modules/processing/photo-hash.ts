export function photoHash(pixels: Buffer) {
  if (pixels.length !== 72)
    throw new Error('Miniatura de comparación inválida.');
  let hash = '';
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      const offset = row * 9 + column;
      hash += (pixels[offset] ?? 0) > (pixels[offset + 1] ?? 0) ? '1' : '0';
    }
  }
  return hash;
}

// Variance of the Laplacian on a small luminance plane. Low contrast scenes
// can also score low, so only expose this measurement as a suggestion.
export function assessPhoto(pixels: Buffer) {
  let sum = 0;
  let squares = 0;
  let clipped = 0;
  for (let y = 1; y < 95; y++) {
    for (let x = 1; x < 95; x++) {
      const i = y * 96 + x;
      const center = pixels.readUInt8(i);
      const laplacian =
        4 * center -
        pixels.readUInt8(i - 1) -
        pixels.readUInt8(i + 1) -
        pixels.readUInt8(i - 96) -
        pixels.readUInt8(i + 96);
      sum += laplacian;
      squares += laplacian * laplacian;
      if (center < 8 || center > 247) clipped++;
    }
  }
  const count = 94 * 94;
  return {
    focus: squares / count - (sum / count) ** 2,
    exposure: 1 - clipped / count,
  };
}
