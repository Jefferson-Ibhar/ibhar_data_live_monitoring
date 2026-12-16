import { useLayoutEffect, type RefObject } from 'react';

/** Below this there is no room for recognisable decorations, so the scene is hidden. */
const MIN_SCENE_HEIGHT = 36;
const GAP = 6;
/** Pages get this long to load and lay out before the scene stops growing. */
const SETTLE_MS = 5000;

interface Box {
  left: number;
  right: number;
  bottom: number;
}

/** Outer boxes of everything visible in the page: cards, text, clipped areas. Transparent wrappers are looked through. */
const collectBoxes = (element: Element, boxes: Element[] = []): Element[] => {
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.position === 'fixed') return boxes;
  const isWrapper =
    element.children.length > 0 &&
    style.display !== 'contents' &&
    style.overflowX === 'visible' &&
    style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
    style.backgroundImage === 'none' &&
    style.borderBottomWidth === '0px' &&
    !Array.from(element.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  if (isWrapper) Array.from(element.children).forEach((child) => collectBoxes(child, boxes));
  else boxes.push(element);
  return boxes;
};

/**
 * Fits the scene into the space that is actually free under the page content, so it can never sit
 * on top of a card or table. If only a right-hand column is in the way, the trees move beside it
 * and the scene uses the height of the open area instead.
 *
 * Sets --scene-h (height), --right-inset and --scene-w (width left of that column) on the element.
 */
export const useFreeSpaceFit = (ref: RefObject<HTMLDivElement | null>) => {
  useLayoutEffect(() => {
    const scene = ref.current;
    const main = scene?.parentElement?.querySelector('main');
    if (!scene || !main) return;

    let page: Element | null = null;
    let pageSince = 0;
    let smallest = Infinity;
    let frame = 0;

    const fit = () => {
      frame = 0;
      if (main.firstElementChild !== page) {
        page = main.firstElementChild;
        pageSince = performance.now();
        smallest = Infinity;
      }
      const width = main.offsetWidth;
      const mainLeft = main.getBoundingClientRect().left;
      const elements: Element[] = [];
      const boxes: Box[] = [];
      for (const child of Array.from(main.children)) {
        if (!(child instanceof HTMLElement)) continue;
        // Measured relative to the page element, which cancels out its entrance animation.
        const childTop = child.getBoundingClientRect().top;
        for (const element of collectBoxes(child)) {
          const rect = element.getBoundingClientRect();
          elements.push(element);
          if (rect.width && rect.height) {
            boxes.push({ left: rect.left - mainLeft, right: rect.right - mainLeft, bottom: child.offsetTop + rect.bottom - childTop });
          }
        }
      }

      const floor = main.offsetTop + main.offsetHeight;
      const limit = Math.min(window.innerHeight * 0.32, width * 0.18);
      const heightLeftOf = (edge: number) =>
        Math.min(limit, ...boxes.filter((box) => box.left < edge).map((box) => floor - box.bottom - GAP));

      let edge = width;
      let height = heightLeftOf(width);
      const worthMoving = height * 1.25;
      for (const box of boxes) {
        if (box.left < width * 0.6) continue;
        const candidate = heightLeftOf(box.left);
        // Of equally tall areas, take the widest.
        if (candidate > worthMoving && (candidate > height || (candidate === height && box.left > edge))) {
          height = candidate;
          edge = box.left;
        }
      }

      // Tables flip between long and short pages every few seconds: follow the longest one
      // instead of resizing back and forth.
      if (performance.now() - pageSince > SETTLE_MS && height > smallest) return elements;
      smallest = height;

      const visible = height >= MIN_SCENE_HEIGHT;
      scene.style.display = visible ? '' : 'none';
      if (visible) {
        scene.style.setProperty('--scene-h', `${Math.floor(height)}px`);
        scene.style.setProperty('--right-inset', `${Math.round(width - edge)}px`);
        scene.style.setProperty('--scene-w', `${Math.round(edge)}px`);
      }
      return elements;
    };

    const update = () => {
      const elements = fit();
      sizes.disconnect();
      sizes.observe(main);
      elements.forEach((element) => sizes.observe(element));
    };
    // Runs at most once per frame, and only when content is added, removed or resized.
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const sizes = new ResizeObserver((entries) => {
      const changed = entries.some((entry) => {
        const key = `${entry.contentRect.width}x${entry.contentRect.height}`;
        if (known.get(entry.target) === key) return false;
        known.set(entry.target, key);
        return true;
      });
      if (changed) schedule();
    });
    const known = new WeakMap<Element, string>();
    const content = new MutationObserver(schedule);
    const onWindowResize = () => {
      page = null; // measure afresh
      schedule();
    };

    update();
    content.observe(main, { childList: true, subtree: true });
    window.addEventListener('resize', onWindowResize);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      content.disconnect();
      window.removeEventListener('resize', onWindowResize);
    };
  }, [ref]);
};
