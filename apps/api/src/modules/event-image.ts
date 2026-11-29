import { z } from 'zod';

export const eventImage = z
  .string()
  .max(120000)
  .refine((value) => {
    if (!/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
    const image = Buffer.from(value.slice('data:image/webp;base64,'.length), 'base64');
    return (
      image.length >= 16 &&
      image.toString('ascii', 0, 4) === 'RIFF' &&
      image.toString('ascii', 8, 12) === 'WEBP' &&
      image.readUInt32LE(4) + 8 === image.length
    );
  }, 'Envie uma imagem WebP em tamanho compatível.');
