import { useLayoutEffect, type RefObject } from 'react';

/** Below this there is no room for recognisable decorations, so the scene is hidden. */
const MIN_SCENE_HEIGHT = 36;
/** Kept clear between the scene and the cards around it. */
const GAP = 6;
/** Pages get this long to load and lay out before the arrangement is kept. */
const SETTLE_MS = 5000;
/** The left and right groups of decorations need this much width, as a multiple of the scene height. */
const MIN_ASPECT = 2.45;
/** Narrower than this, a scene with a wide centrepiece has to stack it above the side groups. */
const COMPACT_ASPECT = 4.8;

/** Height of the mobile navigation bar, shown below Tailwind's md breakpoint. */
const MOBILE_NAV_HEIGHT = 64;
const SCROLL_IDLE_MS = 150;

interface Box {
  left: number;
  right: number;
  bottom: number;
  /** Solid boxes hide whatever is behind them; text and see-through panels do not. */
  solid: boolean;
}

interface Layout {
  left: number;
  right: number;
  height: number;
  /** The scene stands partly behind solid cards because no open area is big enough. */
  behind: boolean;
}

const isSolid = (element: Element): boolean => {
  const { backgroundColor, backgroundImage, opacity } = getComputedStyle(element);
  if (backgroundImage !== 'none') return backgroundImage.includes('gradient') && !backgroundImage.includes('rgba');
  return backgroundColor.startsWith('rgb(') && !backgroundColor.includes('/') && opacity !== '0';
};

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

const freeHeight = (boxes: Box[], floor: number, left: number, right: number) =>
  Math.min(Infinity, ...boxes.filter((b) => b.left < right && b.right > left).map((b) => floor - b.bottom - GAP));

/** Picks the place at the bottom of the screen where the scene can be largest. */
const chooseLayout = (boxes: Box[], floor: number, width: number): Layout => {
  const limit = Math.min(window.innerHeight * 0.36, width * 0.18);
  const nearby = boxes.filter((box) => floor - box.bottom - GAP < limit);
  const starts = [...new Set([0, ...nearby.map((box) => Math.ceil(box.right))])];
  const ends = [...new Set([width, ...nearby.map((box) => Math.floor(box.left))])];

  let best: Layout = { left: 0, right: width, height: 0, behind: false };
  for (const left of starts) {
    for (const right of ends) {
      if (right <= left) continue;
      const height = Math.min(limit, (right - left) / MIN_ASPECT, freeHeight(nearby, floor, left, right));
      // A noticeably taller place wins; otherwise the wider one does.
      const taller = height > best.height * 1.15;
      const wider = height > best.height * 0.95 && right - left > best.right - best.left;
      if (taller || wider) best = { left, right, height, behind: false };
    }
  }

  // Too small everywhere: keep the scene big and let the solid cards stand in front of it.
  const wanted = Math.min(window.innerHeight * 0.3, width * 0.18);
  if (best.height < wanted * 0.75) {
    best = { left: 0, right: width, height: Math.min(wanted, width / MIN_ASPECT), behind: true };
  }
  // Text and see-through panels must never have the scene behind them.
  const clear = freeHeight(nearby.filter((box) => !box.solid), floor, 0, width);
  return { ...best, height: Math.min(best.height, clear) };
};

/** Whether a layout chosen earlier still avoids everything it has to avoid. */
const stillFits = ({ left, right, height, behind }: Layout, boxes: Box[], floor: number) =>
  height <= freeHeight(boxes.filter((box) => !box.solid), floor, 0, Infinity) + 1 &&
  (behind || height <= freeHeight(boxes, floor, left, right) + 1);

/**
 * Places the scene along the bottom of the screen: in the open area where it can be largest or, when data
 * fills the page, at a large size behind the cards. It is never painted over page content, and
 * never stands behind text or see-through panels.
 *
 * Sets --scene-h (height), --left-inset and --right-inset (edges of the chosen area), --scene-w
 * (its width), and data-compact when the area is narrow.
 */
export const useFreeSpaceFit = (ref: RefObject<HTMLDivElement | null>) => {
  useLayoutEffect(() => {
    const scene = ref.current;
    const main = scene?.parentElement?.querySelector('main');
    if (!scene || !main) return;

    let page: Element | null = null;
    let pageSince = 0;
    let current: Layout | null = null;
    let frame = 0;

    const fit = () => {
      frame = 0;
      if (main.firstElementChild !== page) {
        page = main.firstElementChild;
        pageSince = performance.now();
        current = null;
      }
      const width = main.offsetWidth;
      const floor = window.innerHeight - (window.innerWidth < 768 ? MOBILE_NAV_HEIGHT : 0);
      const mainLeft = main.getBoundingClientRect().left;
      const elements: Element[] = [];
      const boxes: Box[] = [];
      for (const child of Array.from(main.children)) {
        if (!(child instanceof HTMLElement)) continue;
        // Measured relative to the page element, which cancels out its entrance animation.
        const childTop = child.getBoundingClientRect().top;
        const top = child.offsetTop - window.scrollY;
        for (const element of collectBoxes(child)) {
          const rect = element.getBoundingClientRect();
          elements.push(element);
          if (rect.width && rect.height && top + rect.top - childTop < floor) {
            boxes.push({
              left: rect.left - mainLeft,
              right: rect.right - mainLeft,
              bottom: top + rect.bottom - childTop,
              solid: isSolid(element),
            });
          }
        }
      }

      // Tables flip between long and short pages every few seconds: once settled, keep the
      // arrangement for as long as it fits instead of moving back and forth.
      if (current && performance.now() - pageSince > SETTLE_MS && stillFits(current, boxes, floor)) return elements;
      current = chooseLayout(boxes, floor, width);

      const { left, right, height } = current;
      const visible = height >= MIN_SCENE_HEIGHT;
      scene.style.display = visible ? '' : 'none';
      if (visible) {
        scene.style.setProperty('--scene-h', `${Math.floor(height)}px`);
        scene.style.setProperty('--left-inset', `${Math.round(left)}px`);
        scene.style.setProperty('--right-inset', `${Math.round(width - right)}px`);
        scene.style.setProperty('--scene-w', `${Math.round(right - left)}px`);
        scene.toggleAttribute('data-compact', right - left < height * COMPACT_ASPECT);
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
    const measureAfresh = () => {
      current = null;
      schedule();
    };
    let scrollTimer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(measureAfresh, SCROLL_IDLE_MS);
    };

    update();
    content.observe(main, { childList: true, subtree: true });
    window.addEventListener('resize', measureAfresh);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(scrollTimer);
      sizes.disconnect();
      content.disconnect();
      window.removeEventListener('resize', measureAfresh);
      window.removeEventListener('scroll', onScroll);
    };
  }, [ref]);
};
