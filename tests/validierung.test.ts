import { describe, expect, it } from 'vitest';
import { RechnungFehler, ciiXmlErzeugen } from '../src/cii.ts';
import type { Rechnung } from '../src/typen.ts';
import {
  ibanGueltig,
  rechnungPruefen,
  steuernummerGueltig,
  ustIdGueltig,
} from '../src/validierung.ts';
import { IBAN_KAEUFER, IBAN_VEREIN, beispielRechnung, beispielVarianten } from './beispiel.ts';

const felder = (r: Rechnung) => rechnungPruefen(r).map((f) => f.feld);

describe('input validation', () => {
  it('accepts the example and every variant', () => {
    expect(rechnungPruefen(beispielRechnung())).toEqual([]);
    for (const [name, r] of Object.entries(beispielVarianten())) {
      expect(rechnungPruefen(r), name).toEqual([]);
    }
  });

  it('checks IBANs by structure, length and checksum', () => {
    expect(ibanGueltig(IBAN_VEREIN)).toBe(true);
    expect(ibanGueltig('de89 3704 0044 0532 0130 00')).toBe(true);
    expect(ibanGueltig('DE89370400440532013001')).toBe(false); // checksum
    expect(ibanGueltig('DE8937040044053201300')).toBe(false); // length
    expect(ibanGueltig('')).toBe(false);
    expect(ibanGueltig('XX00')).toBe(false);
  });

  it('checks VAT numbers and tax numbers', () => {
    expect(ustIdGueltig('DE123456789')).toBe(true);
    expect(ustIdGueltig('DE 123 456 789')).toBe(true);
    expect(ustIdGueltig('DE12345678')).toBe(false);
    expect(ustIdGueltig('ATU12345678')).toBe(true);
    expect(steuernummerGueltig('12/345/67890')).toBe(true);
    expect(steuernummerGueltig('123/456/78901')).toBe(true);
    expect(steuernummerGueltig('12/345')).toBe(false);
    expect(steuernummerGueltig('ABC/123/45678')).toBe(false);
  });

  it('reports every missing Pflichtangabe at once', () => {
    const leer: Rechnung = beispielRechnung({
      nummer: '',
      datum: '2026-02-30',
      verkaeufer: { name: ' ', anschrift: { strasse: '', plz: '', ort: '', land: 'de' } },
      kaeufer: { name: '', anschrift: { strasse: '', plz: '', ort: '', land: 'DE' } },
      positionen: [],
    });
    const f = felder(leer);
    for (const erwartet of [
      'nummer',
      'datum',
      'verkaeufer.name',
      'verkaeufer.anschrift.strasse',
      'verkaeufer.anschrift.plz',
      'verkaeufer.anschrift.ort',
      'verkaeufer.anschrift.land',
      'verkaeufer.ustIdNr',
      'kaeufer.name',
      'kaeufer.anschrift.strasse',
      'positionen',
    ])
      expect(f, erwartet).toContain(erwartet);
  });

  it('requires VAT ID or tax number of the seller', () => {
    const b = beispielRechnung();
    const ohne = beispielRechnung({
      verkaeufer: { name: b.verkaeufer.name, anschrift: b.verkaeufer.anschrift },
    });
    expect(felder(ohne)).toEqual(['verkaeufer.ustIdNr']);
  });

  it('checks dates: real days, period order, due date not before issue date', () => {
    expect(
      felder(
        beispielRechnung({ leistung: { art: 'zeitraum', von: '2026-10-31', bis: '2026-10-01' } }),
      ),
    ).toEqual(['leistung.bis']);
    expect(felder(beispielRechnung({ leistung: { art: 'tag', datum: '19.11.2026' } }))).toEqual([
      'leistung.datum',
    ]);
    expect(felder(beispielRechnung({ faelligAm: '2026-11-01' }))).toEqual(['faelligAm']);
  });

  it('checks positions: quantity, unit, price, rate per category, exemption reason', () => {
    const p = beispielRechnung().positionen[0] as NonNullable<Rechnung['positionen'][0]>;
    const mit = (a: Partial<typeof p>) =>
      felder(beispielRechnung({ positionen: [{ ...p, ...a }] }));
    expect(mit({ mengeTausendstel: 0 })).toEqual(['positionen[0].menge']);
    expect(mit({ mengeTausendstel: 1.5 })).toEqual(['positionen[0].menge']);
    expect(mit({ einheit: 'Stück' })).toEqual(['positionen[0].einheit']);
    expect(mit({ einzelpreisCent: -1 })).toEqual(['positionen[0].einzelpreis']);
    expect(mit({ steuersatzHundertstel: 0 })).toEqual(['positionen[0].steuersatz']);
    expect(mit({ steuerkategorie: 'Z' })).toEqual(['positionen[0].steuersatz']);
    expect(mit({ steuerkategorie: 'E', steuersatzHundertstel: 0 })).toEqual([
      'positionen[0].befreiungsgrund',
    ]);
    expect(mit({ steuerkategorie: 'AE', steuersatzHundertstel: 0, befreiungsgrund: 'RC' })).toEqual(
      ['kaeufer.ustIdNr'],
    );
    expect(mit({ bezeichnung: '' })).toEqual(['positionen[0].bezeichnung']);
  });

  it('wants one exemption reason per category', () => {
    const e = {
      bezeichnung: 'a',
      mengeTausendstel: 1000,
      einheit: 'C62',
      einzelpreisCent: 100,
      steuerkategorie: 'E' as const,
      steuersatzHundertstel: 0,
    };
    const r = beispielRechnung({
      positionen: [
        { ...e, befreiungsgrund: 'A' },
        { ...e, befreiungsgrund: 'B' },
      ],
    });
    expect(felder(r)).toEqual(['positionen[1].befreiungsgrund']);
  });

  it('checks the payment data of a direct debit', () => {
    const lastschrift = (a: {
      glaeubigerId?: string;
      mandatsreferenz?: string;
      kaeuferIban?: string;
    }) =>
      felder(
        beispielRechnung({
          zahlung: {
            art: 'lastschrift',
            glaeubigerId: 'DE98ZZZ09999999999',
            mandatsreferenz: 'M-1',
            kaeuferIban: IBAN_KAEUFER,
            ...a,
          },
        }),
      );
    expect(lastschrift({})).toEqual([]);
    expect(lastschrift({ glaeubigerId: '' })).toEqual(['zahlung.glaeubigerId']);
    expect(lastschrift({ glaeubigerId: 'DE98ZZZ0999' })).toEqual(['zahlung.glaeubigerId']);
    expect(lastschrift({ mandatsreferenz: '' })).toEqual(['zahlung.mandatsreferenz']);
    expect(lastschrift({ mandatsreferenz: 'Ä'.repeat(3) })).toEqual(['zahlung.mandatsreferenz']);
    expect(lastschrift({ kaeuferIban: 'DE00' })).toEqual(['zahlung.kaeuferIban']);
    expect(
      felder(
        beispielRechnung({ zahlung: { art: 'ueberweisung', konto: { iban: 'DE00', bic: 'xx' } } }),
      ),
    ).toEqual(['zahlung.konto.iban', 'zahlung.konto.bic']);
  });

  it('rejects control characters that XML cannot carry', () => {
    expect(felder(beispielRechnung({ hinweis: 'a\u0001b' }))).toEqual(['hinweis']);
  });

  it('refuses to write XML for incomplete input and lists the problems', () => {
    const kaputt = beispielRechnung({ nummer: '', positionen: [] });
    expect(() => ciiXmlErzeugen(kaputt)).toThrow(RechnungFehler);
    try {
      ciiXmlErzeugen(kaputt);
    } catch (e) {
      expect((e as RechnungFehler).fehler.map((f) => f.feld)).toEqual(['nummer', 'positionen']);
    }
  });
});
