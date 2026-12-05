/**
 * What the slip needs before it is measured and printed.
 *
 * The dashboard fades its content in (opacity plus a blur filter). A print taken
 * during that animation paints the slip grey, and Chromium rasterises any printed
 * subtree that sits under a filter, so the check would come out as a faded image
 * instead of text. The print stylesheet neutralises those properties; this jumps
 * the animation to its end as well, so the state that paints is the final one.
 *
 * The fonts matter for the same reason in a different way: the slip's height is
 * its text, so measuring before the font has loaded gives a page that is too
 * short and clips the bottom of the check.
 */
export async function waitForPrintReady(root?: HTMLElement | null): Promise<void> {
  const sheet = root ?? (document.querySelector('.receipt-root, .print-page, .shift-rep') as HTMLElement | null);
  if (sheet && typeof document.getAnimations === 'function') {
    for (const animation of document.getAnimations()) {
      const target = (animation.effect as KeyframeEffect | null)?.target as Element | null;
      if (!target) continue;
      const onTheWay = target === sheet || sheet.contains(target) || target.contains(sheet);
      if (!onTheWay) continue;
      try {
        animation.finish(); // an entrance animation: land on its final state now
      } catch {
        /* infinite animations cannot be finished, and none of them print */
      }
    }
  }
  try {
    await document.fonts?.ready;
  } catch {
    /* a font that fails to load must not stop the check printing */
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}
