import { cleanPer100 } from './nutrition';
import type { Per100 } from './types';

/* Packaged foods by their barcode, from Open Food Facts: a free, open
   database of shop products filled in by volunteers (no key; it allows calls
   from the browser). Its values can be missing or wrong, so the review
   screen is always shown before anything is saved.

   Reading the code: Chrome on Android has a built-in BarcodeDetector, used
   on the live camera (needs https, or localhost) and on a photo. Desktop
   Chrome on Windows has none, so there the number is typed in. */

const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'code,product_name,product_name_en,brands,nutriments,serving_quantity';
const KJ_PER_KCAL = 4.184;
export const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

export type Lookup =
  | { status: 'found'; code: string; name: string; per100: Per100; servingGrams: number | null }
  | { status: 'no_values'; code: string; name: string }
  | { status: 'not_found'; code: string };

export class LookupError extends Error {}

/** Digits only; a product code has 8, 12, 13 or 14 of them. */
export function cleanCode(text: string): string | null {
  const digits = text.replace(/\D/g, '');
  return [8, 12, 13, 14].includes(digits.length) ? digits : null;
}

interface OffProduct {
  product_name?: string;
  product_name_en?: string;
  brands?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, number | string | undefined>;
}

/** Per-100 g values from Open Food Facts' nutriments (kJ when kcal is missing). */
export function offPer100(nutriments: OffProduct['nutriments']): Per100 | null {
  if (!nutriments) {
    return null;
  }
  const number = (name: string): number | undefined => {
    const value = Number(nutriments[name]);
    return nutriments[name] === undefined || !Number.isFinite(value) ? undefined : value;
  };
  const kj = number('energy-kj_100g') ?? number('energy_100g');
  const kcal = number('energy-kcal_100g') ?? (kj === undefined ? undefined : kj / KJ_PER_KCAL);
  if (kcal === undefined) {
    return null;
  }
  return cleanPer100({
    kcal,
    p: number('proteins_100g') ?? 0,
    c: number('carbohydrates_100g') ?? 0,
    f: number('fat_100g') ?? 0,
  });
}

/** "Name, Brand" (or whichever of them is there). */
function productName(product: OffProduct): string {
  const name = (product.product_name || product.product_name_en || '').trim();
  const brand = (product.brands || '').split(',')[0].trim();
  if (name && brand && !name.toLowerCase().includes(brand.toLowerCase())) {
    return `${name}, ${brand}`;
  }
  return name || brand || 'Packaged food';
}

export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<Lookup> {
  let response: Response;
  try {
    response = await fetch(`${PRODUCT_URL}${code}.json?fields=${FIELDS}`, { signal });
  } catch (e) {
    if (signal?.aborted) {
      throw e;
    }
    throw new LookupError('network');
  }
  if (response.status === 404) {
    return { status: 'not_found', code };
  }
  if (!response.ok) {
    throw new LookupError(String(response.status));
  }
  const body = (await response.json()) as { status?: number; product?: OffProduct };
  if (!body.status || !body.product) {
    return { status: 'not_found', code };
  }
  const name = productName(body.product);
  const per100 = offPer100(body.product.nutriments);
  if (!per100) {
    return { status: 'no_values', code, name };
  }
  const serving = Number(body.product.serving_quantity);
  return {
    status: 'found',
    code,
    name,
    per100,
    servingGrams: Number.isFinite(serving) && serving > 0 ? serving : null,
  };
}

/* ---------------- reading the code ---------------- */

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}
type DetectorClass = new (options: { formats: string[] }) => BarcodeDetectorLike;

const detectorClass = (): DetectorClass | undefined =>
  (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;

/** Whether this browser can read barcodes from pictures. */
export const canDetect = (): boolean => Boolean(detectorClass());

/** Whether the live camera can be used (a detector, a camera, a secure page). */
export const canScanLive = (): boolean =>
  canDetect() && window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);

let detector: BarcodeDetectorLike | null = null;

/** The first product code found in a picture or video frame, or null. */
export async function detectCode(source: ImageBitmapSource): Promise<string | null> {
  const Detector = detectorClass();
  if (!Detector) {
    return null;
  }
  detector ??= new Detector({ formats: FORMATS });
  const found = await detector.detect(source);
  for (const barcode of found) {
    const code = cleanCode(barcode.rawValue);
    if (code) {
      return code;
    }
  }
  return null;
}
