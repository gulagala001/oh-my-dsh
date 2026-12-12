import { useLayoutEffect, useState } from 'react';

export function anchoredPosition(anchor, panel, viewport, side = 'bottom', gap = 8, margin = 12) {
  const { offsetLeft = 0, offsetTop = 0, width, height } = viewport;
  const dx = Math.min(margin, width / 2), dy = Math.min(margin, height / 2);
  const x = offsetLeft + dx, y = offsetTop + dy;
  const maxWidth = width - 2 * dx, maxHeight = height - 2 * dy;
  const w = Math.min(panel.width, maxWidth), h = Math.min(panel.height, maxHeight);
  const above = anchor.top - gap - y, below = y + maxHeight - anchor.bottom - gap;
  const topSide = side === 'top' ? above >= h || above >= below : below < h && above > below;
  return {
    left: Math.max(x, Math.min(anchor.right - w, x + maxWidth - w)),
    top: Math.max(y, Math.min(topSide ? anchor.top - gap - h : anchor.bottom + gap, y + maxHeight - h)),
    maxWidth, maxHeight, overflowY: 'auto',
  };
}

// Read after layout on first open. Coalesce subsequent scroll, resize and
// visual viewport events so a frame only needs one pair of layout reads.
export function useAnchoredPosition({ open, anchorRef, panelRef, side = 'bottom', gap = 8, margin = 12 }) {
  const [position, setPosition] = useState(null);
  useLayoutEffect(() => {
    const anchor = anchorRef.current, panel = panelRef.current;
    const view = anchor?.ownerDocument.defaultView;
    if (!open || !view || !panel) { setPosition(null); return; }
    const viewport = view.visualViewport;
    const place = () => {
      const next = anchoredPosition(anchor.getBoundingClientRect(), panel.getBoundingClientRect(),
        viewport ?? { width: view.innerWidth, height: view.innerHeight }, side, gap, margin);
      setPosition(old => old && Object.keys(next).every(key => old[key] === next[key]) ? old : next);
    };
    place();
    let frame, closed = false;
    const schedule = () => {
      if (closed || frame !== undefined) return;
      if (!view.requestAnimationFrame) return place();
      frame = view.requestAnimationFrame(() => {
        frame = undefined;
        if (!closed) place();
      });
    };
    const observer = view.ResizeObserver && new view.ResizeObserver(schedule);
    observer?.observe(anchor); observer?.observe(panel);
    view.addEventListener('resize', schedule);
    view.addEventListener('scroll', schedule, true);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    return () => {
      closed = true;
      if (frame !== undefined) view.cancelAnimationFrame?.(frame);
      observer?.disconnect();
      view.removeEventListener('resize', schedule);
      view.removeEventListener('scroll', schedule, true);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
    };
  }, [open, anchorRef, panelRef, side, gap, margin]);
  return open ? position : null;
}
