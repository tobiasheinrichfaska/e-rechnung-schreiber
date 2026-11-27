import { describe, expect, it } from 'vitest';
import {
  centDeutsch,
  centText,
  dezimalLesen,
  mengeText,
  positionssummeCent,
  rundenHalbAufwaerts,
  satzText,
  steuerCent,
} from '../src/betrag.ts';

describe('exact amounts', () => {
  it('rounds half away from zero without floating point', () => {
    expect(rundenHalbAufwaerts(5n, 10n)).toBe(1n);
    expect(rundenHalbAufwaerts(4n, 10n)).toBe(0n);
    expect(rundenHalbAufwaerts(-5n, 10n)).toBe(-1n);
    expect(rundenHalbAufwaerts(-4n, 10n)).toBe(0n);
    expect(() => rundenHalbAufwaerts(1n, 0n)).toThrow();
  });

  it('computes position totals where floats fail (1.005 style cases)', () => {
    // 0,333 × 3,33 € would be 1.10889 € → 1,11 €
    expect(positionssummeCent(333, 333)).toBe(111);
    // 1,5 × 0,03 € = 0,045 € → rounds up to 0,05 €
    expect(positionssummeCent(1500, 3)).toBe(5);
    // 333 × 0,07 € = 23,31 €
    expect(positionssummeCent(333000, 7)).toBe(2331);
    expect(positionssummeCent(0, 100)).toBe(0);
  });

  it('computes VAT from the base and the rate in hundredths', () => {
    expect(steuerCent(10000, 1900)).toBe(1900);
    expect(steuerCent(4990, 700)).toBe(349); // 3,493 → 3,49
    expect(steuerCent(7500, 1900)).toBe(1425);
    expect(steuerCent(10, 1900)).toBe(2); // 0,019 → 0,02
    expect(steuerCent(12345, 0)).toBe(0);
  });

  it('formats amounts, quantities and rates', () => {
    expect(centText(5)).toBe('0.05');
    expect(centText(123456)).toBe('1234.56');
    expect(centText(-250)).toBe('-2.50');
    expect(centDeutsch(123456789)).toBe('1.234.567,89');
    expect(centDeutsch(-5)).toBe('-0,05');
    expect(mengeText(1000)).toBe('1');
    expect(mengeText(1500)).toBe('1.5');
    expect(mengeText(25)).toBe('0.025');
    expect(satzText(1900)).toBe('19');
    expect(satzText(550)).toBe('5.5');
    expect(satzText(0)).toBe('0');
  });

  it('reads typed numbers', () => {
    expect(dezimalLesen('12,5', 2)).toBe(1250);
    expect(dezimalLesen('1.234,56', 2)).toBe(123456);
    expect(dezimalLesen('12.50', 2)).toBe(1250);
    expect(dezimalLesen(' 7 ', 3)).toBe(7000);
    expect(dezimalLesen('0,125', 3)).toBe(125);
  });

  it('refuses what is no number or has too many decimals', () => {
    expect(dezimalLesen('', 2)).toBeUndefined();
    expect(dezimalLesen('abc', 2)).toBeUndefined();
    expect(dezimalLesen('1,234', 2)).toBeUndefined();
    expect(dezimalLesen('1e5', 2)).toBeUndefined();
    expect(dezimalLesen('99999999999999999999', 2)).toBeUndefined();
  });
});
