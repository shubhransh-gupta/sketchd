import type { DrawingElement, Point } from '../types';
import { generateElementId } from './canvas';

export const MAX_IMAGE_SIZE_BYTES = 200 * 1024; // 200 KB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
]);

export const ALLOWED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif'];

export const IMAGE_ACCEPT_ATTR =
  '.png,.jpg,.jpeg,.gif,image/png,image/jpeg,image/gif';

export const INVALID_IMAGE_FORMAT_MESSAGE =
  'Only PNG, JPG, JPEG, and GIF images are allowed.';

export const IMAGE_TOO_LARGE_MESSAGE =
  'Image size must be 200 KB or less.';

export type ImageValidationResult =
  | { valid: true }
  | { valid: false; error: string };

export function validateImageFile(
  file: Pick<File, 'name' | 'type' | 'size'>,
): ImageValidationResult {
  const mime = (file.type || '').toLowerCase();
  const lowerName = (file.name || '').toLowerCase();
  const dotIndex = lowerName.lastIndexOf('.');
  const ext = dotIndex >= 0 ? lowerName.slice(dotIndex) : '';

  const hasAllowedMime = mime !== '' && ALLOWED_IMAGE_MIME_TYPES.has(mime);
  const hasAllowedExt = ext !== '' && ALLOWED_IMAGE_EXTENSIONS.includes(ext);

  // Reject if MIME is present and not allowed, or if extension is present and not allowed,
  // or if neither provides an allowed image format.
  if (
    (mime !== '' && !hasAllowedMime) ||
    (ext !== '' && !hasAllowedExt) ||
    (!hasAllowedMime && !hasAllowedExt)
  ) {
    return { valid: false, error: INVALID_IMAGE_FORMAT_MESSAGE };
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return { valid: false, error: IMAGE_TOO_LARGE_MESSAGE };
  }

  return { valid: true };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function placeImageElement(
  dataUrl: string,
  centerPoint: Point,
  addElement: (element: DrawingElement) => void,
  onPlaced?: () => void,
): void {
  const img = new Image();
  img.onload = () => {
    const maxSize = 480;
    let w = img.naturalWidth || 200;
    let h = img.naturalHeight || 200;
    if (w > maxSize || h > maxSize) {
      const scale = maxSize / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    addElement({
      id: generateElementId(),
      type: 'image',
      x: Math.round(centerPoint.x - w / 2),
      y: Math.round(centerPoint.y - h / 2),
      width: w,
      height: h,
      angle: 0,
      dataUrl,
      strokeColor: 'transparent',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 0,
      roughness: 0,
      opacity: 1,
      locked: false,
    });
    onPlaced?.();
  };
  img.src = dataUrl;
}
