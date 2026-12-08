import { auth } from './firebase';
import { ExtractedProductDraft } from './productExtractorUtils';

async function fileToCompressedBase64(
  file: File,
  maxDim = 1280
): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({ base64, mimeType: 'image/jpeg' });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function extractProductDetailsFromImages(params: {
  files: File[];
  hintName?: string;
  existingSubcategories?: string[];
}): Promise<ExtractedProductDraft> {
  const { files, hintName, existingSubcategories } = params;

  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Please sign in as admin to use AI Photo Scan.');
  }
  const token = await user.getIdToken();

  const compressedImages = await Promise.all(
    files.slice(0, 3).map((f) => fileToCompressedBase64(f))
  );

  const res = await fetch('/api/admin/products/extract-from-image', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      images: compressedImages,
      hintName: hintName?.trim() || undefined,
      existingSubcategories,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'AI product scan failed.');
  }

  return data.product as ExtractedProductDraft;
}
