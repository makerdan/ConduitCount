import JsBarcode from 'jsbarcode';
import type { CatalogItem, YardShelf } from '@workspace/api-client-react';

export type LabelKind = 'item' | 'shelf';
export type LabelSpec = { key: string; kind: LabelKind; code: string; heading: string; lines: string[]; fileName: string };

const svgNs = 'http://www.w3.org/2000/svg';
// Keep wide UUID-based CODE128 labels at a useful module size, both as an
// individual image and on paper. Never compress two long codes across a page.
const LABEL_WIDTH = 1000;
const LINE_CHARS = 24;

export function itemBarcodeValue(itemId: string) { return `CC1:I:${itemId.toLowerCase()}`; }
export function shelfBarcodeValue(shelfId: string) { return `CC1:S:${shelfId.toLowerCase()}`; }

export function xmlEscape(value: string) {
  return value.replace(/[<>&'"]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[ch] as string));
}

/** Wrap without ever dropping characters; long unbroken tokens are hard-split. */
export function wrapLabelText(text: string, max = LINE_CHARS): string[] {
  const lines: string[] = [];
  let current = '';
  for (const raw of text.trim().split(/\s+/).filter(Boolean)) {
    let word = raw;
    while (word.length > max) {
      if (current) { lines.push(current); current = ''; }
      lines.push(word.slice(0, max));
      word = word.slice(max);
    }
    if (!current) current = word;
    else if (current.length + 1 + word.length <= max) current += ` ${word}`;
    else { lines.push(current); current = word; }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function safeFile(value: string) { return value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'label'; }

export function itemLabel(item: CatalogItem): LabelSpec {
  return {
    key: `item-${item.id}`, kind: 'item', code: itemBarcodeValue(item.id), heading: 'INTERNAL SKU',
    lines: [...wrapLabelText(item.vendor), ...wrapLabelText(item.sku)],
    fileName: `internal-sku-${safeFile(`${item.vendor}-${item.sku}`)}.svg`,
  };
}
export function shelfLabel(shelf: YardShelf): LabelSpec {
  return {
    key: `shelf-${shelf.id}`, kind: 'shelf', code: shelf.barcode || shelfBarcodeValue(shelf.id), heading: 'INTERNAL SHELF',
    lines: wrapLabelText(shelf.name), fileName: `internal-shelf-${safeFile(shelf.name)}.svg`,
  };
}

function barcodeSvg(code: string): { markup: string; width: number; height: number } {
  const node = document.createElementNS(svgNs, 'svg');
  JsBarcode(node, code, { format: 'CODE128', displayValue: false, margin: 0, width: 2, height: 80, background: '#ffffff', lineColor: '#111a17' });
  const width = Number(node.getAttribute('width')) || 400;
  const height = Number(node.getAttribute('height')) || 80;
  return { markup: node.innerHTML, width, height };
}

/** Build a standalone, print-safe SVG label. Barcode is CODE128; text is never truncated. */
export function renderLabelSvg(label: LabelSpec): string {
  const pad = 40;
  const lineHeight = 42;
  const headingY = pad + 20;
  const nameTop = headingY + 70;
  const barcode = barcodeSvg(label.code);
  const barcodeTop = nameTop + label.lines.length * lineHeight + 4;
  const innerWidth = LABEL_WIDTH - pad * 2;
  const barcodeHeight = 120;
  const codeLines = wrapLabelText(label.code, 46);
  const codeTop = barcodeTop + barcodeHeight + 28;
  const total = codeTop + codeLines.length * 22 + pad - 4;
  const text = label.lines.map((line, i) => `<text x="${pad}" y="${nameTop + i * lineHeight}" font-family="Helvetica, Arial, sans-serif" font-size="36" font-weight="700" fill="#111a17">${xmlEscape(line)}</text>`).join('');
  const code = codeLines.map((line, i) => `<text x="${LABEL_WIDTH / 2}" y="${codeTop + i * 22}" text-anchor="middle" font-family="Courier New, monospace" font-size="20" fill="#33413c">${xmlEscape(line)}</text>`).join('');
  return `<svg xmlns="${svgNs}" width="${LABEL_WIDTH}" height="${total}" viewBox="0 0 ${LABEL_WIDTH} ${total}" role="img" aria-label="${xmlEscape(`${label.heading} ${label.lines.join(' ')}`)}">`
    + `<rect x="1" y="1" width="${LABEL_WIDTH - 2}" height="${total - 2}" rx="8" fill="#ffffff" stroke="#111a17" stroke-width="2"/>`
    + `<text x="${pad}" y="${headingY}" font-family="Courier New, monospace" font-size="24" font-weight="700" letter-spacing="2" fill="#286446">${label.heading}</text>`
    + `<text x="${pad}" y="${headingY + 28}" font-family="Courier New, monospace" font-size="20" fill="#66736f">ConduitCount - not a manufacturer code</text>`
    + text
    + `<svg x="${pad}" y="${barcodeTop}" width="${innerWidth}" height="${barcodeHeight}" viewBox="0 0 ${barcode.width} ${barcode.height}" preserveAspectRatio="none">${barcode.markup}</svg>`
    + code + '</svg>';
}

export function downloadLabel(label: LabelSpec) {
  const blob = new Blob([renderLabelSvg(label)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = label.fileName;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function labelSheetHtml(labels: LabelSpec[], title: string, autoPrint = false): string {
  const body = labels.map(label => `<div class="label">${renderLabelSvg(label)}</div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${xmlEscape(title)}</title><style>
    @page { size: letter portrait; margin: 10mm; }
    body { margin: 0; font-family: Helvetica, Arial, sans-serif; color: #111a17; }
    h1 { font-size: 14px; margin: 0 0 8px; }
    .label { break-inside: avoid; page-break-inside: avoid; margin-bottom: 6mm; }
    .label > svg { width: 100%; height: auto; display: block; }
  </style></head><body><h1>${xmlEscape(title)}</h1><div class="sheet">${body}</div>
  ${autoPrint ? "<script>window.addEventListener('load',function(){setTimeout(function(){window.print();},150);});</script>" : ''}</body></html>`;
}

export function downloadLabelSheet(labels: LabelSpec[], title: string) {
  const url = URL.createObjectURL(new Blob([labelSheetHtml(labels, title)], { type: 'text/html' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'conduitcount-internal-labels.html';
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a print-ready sheet. Returns false if the browser blocked the window. */
export function printLabels(labels: LabelSpec[], title: string): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(labelSheetHtml(labels, title, true));
  win.document.close();
  return true;
}
