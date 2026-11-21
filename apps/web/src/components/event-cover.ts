export async function prepareEventCover(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw new Error('Escolha uma imagem JPG, PNG ou WebP de até 10 MB.');

  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Não foi possível preparar a imagem.');
    for (const maxWidth of [800, 640, 480, 320]) {
      const scale = Math.min(1, maxWidth / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL('image/webp', 0.78);
      if (result.startsWith('data:image/webp;base64,') && result.length <= 120000) return result;
    }
    throw new Error('Não foi possível reduzir a imagem. Escolha outro arquivo.');
  } finally {
    image.close();
  }
}
