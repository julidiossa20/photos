import { recipeImageMaxBytes } from '@photos/shared';

export async function prepareRecipeImage(file: File) {
  if (file.size > 20 * 1024 * 1024)
    throw new Error('Elige una imagen de hasta 20 MB.');
  const image = await createImageBitmap(file).catch(() => {
    throw new Error(
      'No pudimos abrir la imagen. Prueba con un JPEG, PNG o WebP.',
    );
  });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No pudimos preparar la foto.');
    for (const edge of [960, 720, 480, 320]) {
      const ratio = Math.min(1, edge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
      if (
        data?.startsWith('/9j/') &&
        data.length <= 4 * Math.floor(recipeImageMaxBytes / 3)
      )
        return data;
    }
    throw new Error('No pudimos reducir el tamaño de la foto.');
  } finally {
    image.close();
  }
}
