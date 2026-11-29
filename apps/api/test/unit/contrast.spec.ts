import { checkMenuContrast, contrastRatio, luminance } from '../../src/themes/contrast';

describe('contrast guard (unit)', () => {
  it('black on white is 21:1, identical colors are 1:1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
    expect(luminance('#ffffff')).toBeCloseTo(1, 5);
  });

  it('blocks text that is unreadable against the background', () => {
    const r = checkMenuContrast({ textColor: '#777777', backgroundColor: '#777777' });
    expect(r.blocked).toBe(true);
  });

  it('blocks text that is unreadable against the card color', () => {
    const r = checkMenuContrast({
      textColor: '#888888', cardColor: '#888888', backgroundColor: '#ffffff',
    });
    expect(r.blocked).toBe(true);
  });

  it('warns (but saves) between 3.0 and 4.5', () => {
    const r = checkMenuContrast({ textColor: '#8a8a8a', backgroundColor: '#ffffff' });
    expect(r.blocked).toBe(false);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('3.45');
  });

  it('passes cleanly at AA and above', () => {
    const r = checkMenuContrast({
      textColor: '#221b13', backgroundColor: '#fbf7f0',
      cardColor: '#ffffff', primaryColor: '#c14e1d',
    });
    expect(r.blocked).toBe(false);
    expect(r.warnings).toHaveLength(0);
  });

  it('warns when the accent disappears into the background', () => {
    const r = checkMenuContrast({
      textColor: '#111111', backgroundColor: '#ffffff', primaryColor: '#fdfdfd',
    });
    expect(r.blocked).toBe(false);
    expect(r.warnings.some((w) => w.includes('Accent'))).toBe(true);
  });
});
