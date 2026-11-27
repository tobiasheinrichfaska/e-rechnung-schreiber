import { describe, expect, it } from 'vitest';
import { summenBerechnen } from '../src/berechnen.ts';
import { beispielRechnung, beispielVarianten } from './beispiel.ts';

describe('totals', () => {
  it('sums net, VAT per rate and gross for the example', () => {
    const s = summenBerechnen(beispielRechnung().positionen);
    expect(s.positionenCent).toEqual([7500, 4990]);
    expect(s.nettoCent).toBe(12490);
    expect(
      s.aufschluesselung.map((z) => [z.kategorie, z.satzHundertstel, z.grundCent, z.steuerCent]),
    ).toEqual([
      ['S', 1900, 7500, 1425],
      ['S', 700, 4990, 349],
    ]);
    expect(s.steuerCent).toBe(1774);
    expect(s.bruttoCent).toBe(14264);
    expect(s.zahlbetragCent).toBe(14264);
  });

  it('rounds VAT once per breakdown line, not per position', () => {
    // two positions of 0,10 € at 19 %: per position 0,02 + 0,02 = 0,04 — per line 0,20 × 19 % = 0,04;
    // three of 0,10 €: per position 0,06, per line 0,30 × 19 % = 0,057 → 0,06 (same) — use 0,05 €:
    // five positions of 0,05 € = 0,25 € → 0,0475 → 0,05, per position 5 × 0,01 = 0,05 too; use 0,03 €:
    // ten positions of 0,03 € = 0,30 € → 0,057 → 0,06, per position 10 × 0,01 = 0,10 (wrong way)
    const p = {
      bezeichnung: 'x',
      mengeTausendstel: 1000,
      einheit: 'C62',
      einzelpreisCent: 3,
      steuerkategorie: 'S' as const,
      steuersatzHundertstel: 1900,
    };
    const s = summenBerechnen(Array.from({ length: 10 }, () => p));
    expect(s.aufschluesselung).toHaveLength(1);
    expect(s.aufschluesselung[0]?.grundCent).toBe(30);
    expect(s.aufschluesselung[0]?.steuerCent).toBe(6);
    expect(s.bruttoCent).toBe(36);
  });

  it('keeps categories apart and carries the exemption reason', () => {
    const s = summenBerechnen(
      beispielVarianten()['nullsatz-und-befreit-gemischt']?.positionen ?? [],
    );
    expect(s.aufschluesselung.map((z) => z.kategorie)).toEqual(['E', 'S', 'Z']);
    expect(s.aufschluesselung[0]?.befreiungsgrund).toContain('§ 4 Nr. 12');
    expect(s.aufschluesselung[0]?.steuerCent).toBe(0);
    expect(s.steuerCent).toBe(1425);
    expect(s.nettoCent).toBe(7500 + 2000 + 9000);
  });

  it('handles an empty list and zero amounts', () => {
    expect(summenBerechnen([]).bruttoCent).toBe(0);
    const s = summenBerechnen([
      {
        bezeichnung: 'Gratis',
        mengeTausendstel: 1000,
        einheit: 'C62',
        einzelpreisCent: 0,
        steuerkategorie: 'S',
        steuersatzHundertstel: 1900,
      },
    ]);
    expect(s.zahlbetragCent).toBe(0);
  });
});
