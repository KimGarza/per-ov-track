// Lambda counts the UTF-8 bytes of its proxy response, where body JSON is itself
// an escaped string. Leave room for metadata, headers, and the proxy envelope.
export const PAGE_ROWS = 200;
const DEFAULT_PAGE_BYTES = 3 * 1024 * 1024;

export function boundedPage(rows, maxBytes = DEFAULT_PAGE_BYTES) {
  const items = [];
  let bytes = 2;
  for (const row of rows) {
    const nextBytes = Buffer.byteLength(JSON.stringify(JSON.stringify(row))) - 2 + Number(items.length > 0);
    if (items.length >= PAGE_ROWS || (items.length && bytes + nextBytes > maxBytes)) break;
    items.push(row);
    bytes += nextBytes;
  }
  return { items, more: items.length < rows.length };
}
