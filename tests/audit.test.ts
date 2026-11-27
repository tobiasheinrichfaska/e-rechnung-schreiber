// Fixes from the audit (2026-11-19): exemption reasons only on E/AE, no half UTF-16 pairs.
import { describe, expect, it } from 'vitest';
import { ciiXmlErzeugen } from '../src/cii.ts';
import { summenBerechnen } from '../src/berechnen.ts';
import type { Position, Rechnung } from '../src/typen.ts';
import { rechnungPruefen } from '../src/validierung.ts';
import { beispielRechnung } from './beispiel.ts';

const position = (aenderung: Partial<Position>): Position => ({
  bezeichnung: 'Beitrag',
  mengeTausendstel: 1000,
  einheit: 'C62',
  einzelpreisCent: 10000,
  steuerkategorie: 'S',
  steuersatzHundertstel: 1900,
  ...aenderung,
});

const mit = (positionen: Position[]): Rechnung => ({ ...beispielRechnung(), positionen });

describe('exemption reasons belong to E and AE only', () => {
  it('a taxed position with a reason is an error and the XML carries none', () => {
    const r = mit([position({ befreiungsgrund: 'Kleinunternehmer gemäß § 19 UStG' })]);
    const fehler = rechnungPruefen(r);
    expect(fehler.some((f) => f.feld.endsWith('befreiungsgrund'))).toBe(true);
    // the writer refuses it, and the breakdown of an S line never carries a reason
    expect(() => ciiXmlErzeugen(r)).toThrow(/Befreiungsgrund/);
    const summen = summenBerechnen(r.positionen);
    expect(summen.aufschluesselung[0]?.befreiungsgrund).toBeUndefined();
  });

  it('zero-rated lines may not carry a reason either', () => {
    const r = mit([
      position({ steuerkategorie: 'Z', steuersatzHundertstel: 0, befreiungsgrund: 'A' }),
    ]);
    expect(rechnungPruefen(r).some((f) => f.feld.endsWith('befreiungsgrund'))).toBe(true);
  });

  it('an exempt line keeps its reason', () => {
    const r = mit([
      position({
        steuerkategorie: 'E',
        steuersatzHundertstel: 0,
        befreiungsgrund: 'Steuerfrei nach § 4 Nr. 22 UStG',
      }),
    ]);
    expect(rechnungPruefen(r)).toEqual([]);
    const summen = summenBerechnen(r.positionen);
    expect(summen.aufschluesselung[0]?.befreiungsgrund).toBe('Steuerfrei nach § 4 Nr. 22 UStG');
  });
});

describe('text must survive UTF-8', () => {
  it('a lone surrogate is refused, a real emoji and umlauts are fine', () => {
    const kaputt = { ...beispielRechnung(), hinweis: 'Gruß \uD83D' };
    expect(rechnungPruefen(kaputt).length).toBeGreaterThan(0);
    const gut = { ...beispielRechnung(), hinweis: 'Gruß aus Köln 😀' };
    expect(rechnungPruefen(gut)).toEqual([]);
  });
});
