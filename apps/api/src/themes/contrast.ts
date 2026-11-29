/**
 * WCAG 2.x relative-luminance contrast, used to keep owners from publishing
 * unreadable color combinations on their public menu.
 *
 * Policy:
 *  - text vs background below 3.0:1 is blocked (hard to read for everyone).
 *  - text vs background below 4.5:1 saves but returns a warning (AA for body).
 *  - accent vs background below 2.0:1 warns only (accent is large/bold text).
 */

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function luminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ContrastCheck {
  /** true when the combination is too unreadable to save at all. */
  blocked: boolean;
  warnings: string[];
}

export function checkMenuContrast(settings: {
  textColor?: string;
  backgroundColor?: string;
  primaryColor?: string;
  cardColor?: string;
}): ContrastCheck {
  const warnings: string[] = [];
  let blocked = false;

  const { textColor, backgroundColor, primaryColor, cardColor } = settings;
  if (textColor && backgroundColor) {
    const body = contrastRatio(textColor, backgroundColor);
    if (body < 3) {
      blocked = true;
    } else if (body < 4.5) {
      warnings.push(
        `Text/background contrast is ${body.toFixed(2)}:1 (below the 4.5:1 readability guideline). The menu may be hard to read.`,
      );
    }
  }
  if (textColor && cardColor) {
    const onCard = contrastRatio(textColor, cardColor);
    if (onCard < 3) {
      blocked = true;
    } else if (onCard < 4.5) {
      warnings.push(
        `Text/card contrast is ${onCard.toFixed(2)}:1 (below the 4.5:1 readability guideline).`,
      );
    }
  }
  if (primaryColor && backgroundColor) {
    const accent = contrastRatio(primaryColor, backgroundColor);
    if (accent < 2) {
      warnings.push(
        `Accent/background contrast is ${accent.toFixed(2)}:1. Prices and highlights may be hard to see.`,
      );
    }
  }
  return { blocked, warnings };
}
