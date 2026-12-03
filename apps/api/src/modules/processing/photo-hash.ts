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
