export const FORM_BANNER_WIDTH = 1600;
export const FORM_BANNER_HEIGHT = 480;

/** Cover-crop a form banner to 1600×480 before it is stored. */
export async function resizeFormBanner(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = FORM_BANNER_WIDTH;
    canvas.height = FORM_BANNER_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not resize banner');
    const scale = Math.max(FORM_BANNER_WIDTH / bitmap.width, FORM_BANNER_HEIGHT / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    ctx.drawImage(bitmap, (FORM_BANNER_WIDTH - width) / 2, (FORM_BANNER_HEIGHT - height) / 2, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('Could not resize banner');
    return blob;
  } finally {
    bitmap.close();
  }
}
