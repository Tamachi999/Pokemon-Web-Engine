// Genera una miniatura 128x128 (data URL PNG) para recursos importados usando
// canvas 2D del navegador. Si el navegador no puede generarla se devuelve null
// y la UI muestra un icono de respaldo.

const THUMB_SIZE = 128;
const THUMB_BACKGROUND = '#0e1621';

export function createImageThumbnailDataUrl(
  srcUrl: string,
  width: number,
  height: number,
  size: number = THUMB_SIZE,
): Promise<string | null> {
  if (width <= 0 || height <= 0) return Promise.resolve(null);

  return new Promise<string | null>((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        if (!context) {
          resolve(null);
          return;
        }
        context.fillStyle = THUMB_BACKGROUND;
        context.fillRect(0, 0, size, size);

        // Escala entera si cabe (pixel art nitido); reduccion proporcional si es grande.
        const rawScale = Math.min(size / width, size / height);
        const scale = rawScale >= 1 ? Math.floor(rawScale) : rawScale;
        const drawWidth = Math.max(1, Math.round(width * scale));
        const drawHeight = Math.max(1, Math.round(height * scale));
        context.imageSmoothingEnabled = false;
        context.drawImage(
          image,
          Math.floor((size - drawWidth) / 2),
          Math.floor((size - drawHeight) / 2),
          drawWidth,
          drawHeight,
        );
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = srcUrl;
  });
}
