export function captureReadingAnchor(root: HTMLElement, viewport: DOMRect) {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  const visible = (rect: DOMRect) => rect.width > 0 && rect.height > 0
    && rect.left < viewport.right && rect.right > viewport.left
    && rect.top < viewport.bottom && rect.bottom > viewport.top
  const firstVisible = () => Array.from(range.getClientRects()).find(visible)

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    if (!text.data.trim()) continue
    range.selectNodeContents(text)
    if (!firstVisible()) continue

    let start = 1
    let end = text.length
    while (start < end) {
      const middle = Math.floor((start + end) / 2)
      range.setEnd(text, middle)
      if (firstVisible()) end = middle
      else start = middle + 1
    }
    range.setStart(text, start - 1)
    range.setEnd(text, start)
    const rect = firstVisible()
    if (rect) return { range, top: Math.max(viewport.top, rect.top) }
  }
}

export function captureReadingOffset(root: HTMLElement, viewport: DOMRect): number | undefined {
  const anchor = captureReadingAnchor(root, viewport)
  if (!anchor) return undefined
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let offset = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node === anchor.range.startContainer) return offset + anchor.range.startOffset
    offset += (node as Text).length
  }
}

export function readingRangeAt(root: HTMLElement, offset: number | undefined): Range | undefined {
  if (offset === undefined || !Number.isSafeInteger(offset) || offset < 0) return undefined
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = (node as Text).length
    if (offset < length) {
      const range = doc.createRange()
      range.setStart(node, offset)
      range.setEnd(node, offset + 1)
      return range
    }
    offset -= length
  }
}
