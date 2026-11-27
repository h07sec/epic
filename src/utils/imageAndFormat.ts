import type { CartItem, ShippingQuoteResponse } from '../types';

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function isValidIndianPincode(pincode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pincode.trim());
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 960,
  quality = 0.78
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload a valid image file (PNG, JPG, or WebP).');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image file must be smaller than 10 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image format.'));
    image.src = dataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const targetWidth = Math.max(1, Math.round(img.width * scale));
  const targetHeight = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable.');
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let output = canvas.toDataURL('image/jpeg', quality);
  if (output.length > 480000) {
    output = canvas.toDataURL('image/jpeg', 0.58);
  }
  if (output.length > 620000) {
    throw new Error('Image is still too large after compression. Please choose a smaller screenshot.');
  }
  return output;
}

export async function fetchLiveShippingRates(params: {
  pickupPincode: string;
  deliveryPincode: string;
  items: CartItem[];
  signal?: AbortSignal;
}): Promise<ShippingQuoteResponse> {
  const response = await fetch('/api/shipping/rates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      pickupPincode: params.pickupPincode,
      deliveryPincode: params.deliveryPincode,
      items: params.items.map((item) => ({
        productId: item.product.id,
        name: item.product.name,
        weightKg: item.product.weightKg,
        lengthCm: item.product.lengthCm,
        breadthCm: item.product.breadthCm,
        heightCm: item.product.heightCm,
        quantity: item.quantity,
        priceInr: item.product.priceInr,
      })),
    }),
  });

  const data = (await response.json()) as ShippingQuoteResponse & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || 'Could not fetch shipping rates for this pin code.');
  }
  return data;
}
