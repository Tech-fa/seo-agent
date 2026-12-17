/** Runs inside Chrome via `browser.evaluatePage`. Must not close over outer scope. */
export function mobilePageAudit(): {
  documentScrollWidth: number;
  viewportWidth: number;
  hasHorizontalOverflow: boolean;
  tinyTextSamples: { text: string; fontSizePx: number }[];
} {
  const docEl = document.documentElement;
  const body = document.body;
  const documentScrollWidth = Math.max(
    docEl.scrollWidth,
    body?.scrollWidth ?? 0,
  );
  const viewportWidth = window.innerWidth;
  const hasHorizontalOverflow = documentScrollWidth > viewportWidth + 1;

  const tinyTextSamples: { text: string; fontSizePx: number }[] = [];
  const walker = document.createTreeWalker(body ?? docEl, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node && tinyTextSamples.length < 20) {
    const text = (node.textContent ?? '').trim();
    if (text.length > 0) {
      const parent = node.parentElement;
      if (parent) {
        const fontSizePx = parseFloat(getComputedStyle(parent).fontSize);
        if (Number.isFinite(fontSizePx) && fontSizePx < 12) {
          tinyTextSamples.push({
            text: text.slice(0, 80),
            fontSizePx,
          });
        }
      }
    }
    node = walker.nextNode();
  }

  return {
    documentScrollWidth,
    viewportWidth,
    hasHorizontalOverflow,
    tinyTextSamples,
  };
}