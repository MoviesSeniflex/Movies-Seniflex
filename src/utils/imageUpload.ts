import { isCloudOwnerConnected, saveMediaAssetToCloud } from '../lib/catalogSync';
import { adminApi } from '../services/adminApi';

const ALLOWED_INPUT_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024; // 15 MB pre-compression limit
const MAX_CLOUD_DATA_URL_LENGTH = 650000; // Fits safely inside Firestore 1 MiB doc limit

export interface ImageUploadPreset {
  maxWidth: number;
  maxHeight: number;
  quality: number;
}

export const IMAGE_UPLOAD_PRESETS: Record<'poster' | 'backdrop', ImageUploadPreset> = {
  poster: { maxWidth: 720, maxHeight: 1080, quality: 0.82 },
  backdrop: { maxWidth: 1280, maxHeight: 720, quality: 0.8 },
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Selected file could not be decoded as an image.'));
    img.src = src;
  });
}

function renderScaledDataUrl(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  quality: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(targetW));
  canvas.height = Math.max(1, Math.round(targetH));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let output = canvas.toDataURL('image/webp', quality);
  if (!output.startsWith('data:image/webp')) {
    output = canvas.toDataURL('image/jpeg', quality);
  }
  return output;
}

export async function compressImageFileToDataUrl(
  file: File,
  preset: ImageUploadPreset
): Promise<string> {
  if (!ALLOWED_INPUT_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Only JPG, PNG, WebP, or GIF image files are supported.');
  }
  if (file.size <= 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Image is too large. Please select a file under 15 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  // Preserve small animated GIFs as-is when they fit under Cloud document cap
  if (file.type.toLowerCase() === 'image/gif' && rawDataUrl.length <= MAX_CLOUD_DATA_URL_LENGTH) {
    return rawDataUrl;
  }

  const img = await loadHtmlImage(rawDataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Could not determine image dimensions.');
  }

  let scale = Math.min(1, preset.maxWidth / srcW, preset.maxHeight / srcH);
  let quality = preset.quality;
  let output = renderScaledDataUrl(img, srcW * scale, srcH * scale, quality) || rawDataUrl;

  // Adaptively step down quality and dimensions if needed so every upload saves permanently to Cloud
  for (let attempt = 0; attempt < 6 && output.length > MAX_CLOUD_DATA_URL_LENGTH; attempt += 1) {
    quality = Math.max(0.45, quality - 0.1);
    scale *= 0.82;
    const candidate = renderScaledDataUrl(img, srcW * scale, srcH * scale, quality);
    if (candidate) output = candidate;
  }

  if (output.length > MAX_CLOUD_DATA_URL_LENGTH) {
    throw new Error('Compressed image is still too large. Please choose a simpler or smaller image.');
  }

  return output;
}

export async function uploadMovieImageFromComputer(
  file: File,
  kind: 'poster' | 'backdrop'
): Promise<{ id: string; url: string; byteSize: number; cloudSaved: boolean }> {
  const preset = IMAGE_UPLOAD_PRESETS[kind];
  const dataUrl = await compressImageFileToDataUrl(file, preset);
  const res = await adminApi.uploadImage({
    dataUrl,
    filename: file.name || `${kind}.webp`,
  });

  let cloudSaved = false;
  if (isCloudOwnerConnected()) {
    await saveMediaAssetToCloud({
      id: res.id,
      mimeType: res.mimeType,
      filename: file.name || `${kind}.webp`,
      dataUrl,
      byteSize: res.byteSize,
    });
    cloudSaved = true;
  }

  return {
    id: res.id,
    url: res.url,
    byteSize: res.byteSize,
    cloudSaved,
  };
}
