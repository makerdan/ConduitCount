import type { CatalogGroupingItem } from './supplied-catalog';

const maxBundleSize = 2_147_483_647; // PostgreSQL integer limit.
export const bundleSizeError = 'Enter a positive whole number of sticks (up to 2,147,483,647), or leave Bundle Size blank.';

export function parseBundleSize(text: string): number | null | undefined {
  const value = text.trim();
  if (!value) return null;
  const size = Number(value);
  return /^\d+$/.test(value) && size > 0 && size <= maxBundleSize ? size : undefined;
}

export function feetPerBundle(size: number | null | undefined, length: number | '') {
  return size == null || length === '' ? null : size * length;
}

const tapeByTradeSize = [
  ['12', 0.5, 'Black'], ['34', 0.75, 'Red'], ['1', 1, 'Blue'],
  ['114', 1.25, 'Red'], ['112', 1.5, 'Black'], ['2', 2, 'Blue'],
  ['212', 2.5, 'Black'], ['3', 3, 'Blue'], ['312', 3.5, 'Black'], ['4', 4, 'Blue'],
] as const;

const fitting = /\b(?:fittings?|coupl(?:ings?|ers?)|connectors?|elbows?|bends?|offsets?|nipples?|adapters?|reducers?|unions?|bushings?|lock\s*nuts?|straps?|clamps?|boxes|conduit bod(?:y|ies)|caps?|plugs?|sleeves?|hubs?|tees?|glands?|hangers?|fasteners?|expansion joints?)\b/i;
const emt = /\b(?:EMT|electrical metallic tubing)\b/i;
const otherConduit = /\b(?:PVC|IMC|RMC|rigid|strut|intermediate metal conduit)\b/i;
const vulgarFractions = { '¼': '1/4', '½': '1/2', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };

export function emtTapeColor(item: CatalogGroupingItem) {
  const sku = item.sku.trim().toUpperCase();
  const baseSku = sku === 'EMT34RED' ? 'EMT34' : sku === 'EMT1BLUE' ? 'EMT1' : sku;
  const skuMatch = tapeByTradeSize.find(([code]) => baseSku === `EMT${code}`);
  const description = `${item.description}\n${item.expandedDescription ?? ''}`;
  if (fitting.test(`${sku.replace(/[-_]/g, ' ')} ${description}`) || otherConduit.test(description)) return undefined;
  if (!skuMatch && !emt.test(description)) return undefined;

  const text = description.replace(/[¼½¾⅛⅜⅝⅞]/g, fraction => ` ${vulgarFractions[fraction as keyof typeof vulgarFractions]}`)
    .replace(/[‐‑‒–—]/g, '-').replace(/⁄/g, '/');
  // Refuse ranges and compound dimensions rather than reading their final number as a size.
  if (/\d\s*(?:[,;&×x+]|\b(?:to|or|and)\b)\s*\d|\d\s*-\s*\d+(?![\d./]|\s*\/)|\d\s*\/\s*\d+\s*\//i.test(text)) return undefined;
  const sizes = new Set(Array.from(text.matchAll(
    /(?<![\w./+-])(?:(?:(\d+)[ \t-]+)?(\d+)[ \t]*\/[ \t]*(\d+)|(\d+(?:\.\d+)?))[ \t]*(?:"|″|”|-?[ \t]*in(?:ch(?:es)?)?\b)/gi,
  ), ([, whole, numerator, denominator, decimal]) => decimal === undefined
    ? Number(whole ?? 0) + Number(numerator) / Number(denominator)
    : Number(decimal)));
  if (skuMatch) sizes.add(skuMatch[1]);
  if (sizes.size !== 1) return undefined;
  const [size] = sizes;
  return tapeByTradeSize.find(([, tradeSize]) => tradeSize === size)?.[2];
}
