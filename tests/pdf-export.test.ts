import { describe, expect, it } from 'vitest';
import { computeSmartPageCutY, type AvoidBreakRange } from '../src/shared/pdf-export';

describe('computeSmartPageCutY', () => {
  it('returns totalHeightPx when remaining content fits on the current page', () => {
    const cutY = computeSmartPageCutY({
      startY: 800,
      maxPageHeightPx: 1000,
      totalHeightPx: 1500,
      avoidRanges: [{ top: 900, bottom: 1100 }],
    });

    expect(cutY).toBe(1500);
  });

  it('moves a straddling table row or block intact onto the next page', () => {
    const avoidRanges: AvoidBreakRange[] = [
      { top: 820, bottom: 950 },
      { top: 960, bottom: 1080 }, // straddles max cut at 1000
    ];

    const cutY = computeSmartPageCutY({
      startY: 0,
      maxPageHeightPx: 1000,
      totalHeightPx: 2200,
      avoidRanges,
    });

    expect(cutY).toBe(959);
  });

  it('pulls a trailing heading onto the next page to avoid orphan headings', () => {
    const avoidRanges: AvoidBreakRange[] = [
      { top: 910, bottom: 950, keepWithNext: true },
      { top: 965, bottom: 1080 }, // straddles cut at 1000 -> moves cut to 964 -> orphan heading pulled to 909
    ];

    const cutY = computeSmartPageCutY({
      startY: 0,
      maxPageHeightPx: 1000,
      totalHeightPx: 2200,
      avoidRanges,
    });

    expect(cutY).toBe(909);
  });

  it('uses fallbackWhitespaceCut for oversized blocks taller than 92% of a page', () => {
    const avoidRanges: AvoidBreakRange[] = [
      { top: 100, bottom: 1500 }, // oversized <pre> or huge block > 920px
    ];

    const cutY = computeSmartPageCutY({
      startY: 0,
      maxPageHeightPx: 1000,
      totalHeightPx: 2200,
      avoidRanges,
      fallbackWhitespaceCut: (_minY, maxEndY) => maxEndY - 24,
    });

    expect(cutY).toBe(976);
  });

  it('uses fallbackWhitespaceCut when no straddling avoid-range blocks exist', () => {
    const cutY = computeSmartPageCutY({
      startY: 0,
      maxPageHeightPx: 1000,
      totalHeightPx: 2500,
      avoidRanges: [{ top: 100, bottom: 400 }],
      fallbackWhitespaceCut: (minY, maxEndY) => {
        expect(minY).toBe(780);
        expect(maxEndY).toBe(1000);
        return 985;
      },
    });

    expect(cutY).toBe(985);
  });
});
