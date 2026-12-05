/**
 * Batch 9: shrink a screenshot before upload. Phone screenshots are 1–5 MB;
 * text stays readable at 1600 px on the long side, which keeps the upload
 * near 200–400 KB and well under the API's 1.5 MB cap.
 */

export const MAX_SCREENSHOT_SIDE = 1600;
export const MAX_SCREENSHOT_FILE_BYTES = 20 * 1024 * 1024;
const JPEG_QUALITY = 0.82;

/** Target size that keeps the aspect ratio and fits in `max` on both sides. */
export function fitWithin(width: number, height: number, max = MAX_SCREENSHOT_SIDE): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** True when the file looks like an image the browser can decode. */
export function isImageFile(file: { type: string; size: number }): boolean {
  return file.type.startsWith('image/') && file.size > 0 && file.size <= MAX_SCREENSHOT_FILE_BYTES;
}

/** Decode, resize and re-encode as a JPEG data URL. */
export async function imageToDataUrl(image: Blob): Promise<string> {
  if (!isImageFile(image)) throw new Error('Pick an image file (a screenshot works best).');
  const bitmap = await createImageBitmap(image).catch(() => {
    throw new Error("That image couldn't be opened. Try a JPEG or PNG screenshot.");
  });
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("This browser can't prepare the image. Try another browser.");
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  } finally {
    bitmap.close();
  }
}
