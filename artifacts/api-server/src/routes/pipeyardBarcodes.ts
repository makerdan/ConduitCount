// App-owned identifiers, never vendor UPC/EAN/GTIN mappings.
export function internalBarcode(type: "item" | "shelf", id: string): string {
  return `CC1:${type === "item" ? "I" : "S"}:${id.toLowerCase()}`;
}

export function parseInternalBarcode(code: string): { type: "item" | "shelf"; id: string } | null {
  const match = /^CC1:([IS]):([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(code.trim());
  return match ? { type: match[1] === "I" ? "item" : "shelf", id: match[2] } : null;
}
