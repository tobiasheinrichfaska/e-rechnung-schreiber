import { describe, expect, it } from 'vitest';
import { ciiXmlErzeugen } from '../src/cii.ts';
import { kaeuferUebernehmen, leeresFormular, rechnungAusFormular } from '../src/formular.ts';
import type { Formular } from '../src/formular.ts';
import { tagPlusTage } from '../src/tag.ts';
import { IBAN_KAEUFER, IBAN_VEREIN } from './beispiel.ts';

const verein = {
  name: 'Bürgerverein Beispielstadt e. V.',
  strasse: 'Vereinsweg 1',
  plz: '12345',
  ort: 'Beispielstadt',
  email: 'kasse@beispielverein.example',
  iban: IBAN_VEREIN,
  bic: 'COBADEFFXXX',
  glaeubigerId: 'DE98ZZZ09999999999',
};

function ausgefuellt(): Formular {
  const f = kaeuferUebernehmen(leeresFormular('2026-11-19', verein), {
    personId: 'p1',
    name: 'Claudia Annahme',
    strasse: 'Gartenweg 47',
    plz: '99993',
    ort: 'Probedorf',
    land: 'DE',
    email: '',
    iban: IBAN_KAEUFER,
    bic: '',
    mandatsreferenz: 'MV-001162',
  });
  return {
    ...f,
    nummer: '2026-001',
    vSteuernummer: '12/345/67890',
    positionen: [
      {
        bezeichnung: 'Saalmiete',
        menge: '2,5',
        einheit: 'HUR',
        einzelpreis: '24,90',
        kategorie: 'S',
        satz: '19',
        befreiungsgrund: '',
        befreiungscode: '',
      },
    ],
  };
}

describe('invoice form', () => {
  it('pre-fills the seller from the club and the due date 14 days ahead', () => {
    const f = leeresFormular('2026-11-19', verein);
    expect(f.vName).toBe('Bürgerverein Beispielstadt e. V.');
    expect(f.iban).toBe(IBAN_VEREIN);
    expect(f.glaeubigerId).toBe('DE98ZZZ09999999999');
    expect(f.faelligAm).toBe('2026-12-03');
    expect(f.positionen).toHaveLength(1);
    expect(leeresFormular('2026-11-19').vName).toBe('');
  });

  it('takes the buyer from a person, including account and mandate', () => {
    const f = ausgefuellt();
    expect(f.kName).toBe('Claudia Annahme');
    expect(f.kaeuferIban).toBe(IBAN_KAEUFER);
    expect(f.mandatsreferenz).toBe('MV-001162');
  });

  it('converts a complete form exactly and the result writes valid XML', () => {
    const u = rechnungAusFormular(ausgefuellt());
    expect(u.fehler).toEqual([]);
    expect(u.rechnung?.positionen[0]).toMatchObject({
      mengeTausendstel: 2500,
      einzelpreisCent: 2490,
      steuersatzHundertstel: 1900,
    });
    expect(ciiXmlErzeugen(u.rechnung as NonNullable<typeof u.rechnung>)).toContain(
      '<ram:LineTotalAmount>62.25</ram:LineTotalAmount>',
    );
  });

  it('switches to a direct debit and a period', () => {
    const u = rechnungAusFormular({
      ...ausgefuellt(),
      zahlungsart: 'lastschrift',
      leistungArt: 'zeitraum',
      leistungVon: '2026-01-01',
      leistungBis: '2026-12-31',
    });
    expect(u.rechnung?.zahlung).toMatchObject({ art: 'lastschrift', mandatsreferenz: 'MV-001162' });
    expect(u.rechnung?.leistung).toEqual({ art: 'zeitraum', von: '2026-01-01', bis: '2026-12-31' });
  });

  it('reports unreadable numbers with the field and no invoice', () => {
    const f = ausgefuellt();
    const u = rechnungAusFormular({
      ...f,
      positionen: [
        {
          ...(f.positionen[0] as NonNullable<(typeof f.positionen)[0]>),
          menge: 'viele',
          einzelpreis: '1,234',
          satz: 'x',
        },
      ],
    });
    expect(u.rechnung).toBeUndefined();
    expect(u.fehler.map((x) => x.feld)).toEqual([
      'positionen[0].menge',
      'positionen[0].einzelpreis',
      'positionen[0].steuersatz',
    ]);
  });

  it('reports the missing Pflichtangaben of an empty form', () => {
    const u = rechnungAusFormular(leeresFormular('2026-11-19', verein));
    expect(u.rechnung).toBeUndefined();
    const felder = u.fehler.map((x) => x.feld);
    expect(felder).toContain('nummer');
    expect(felder).toContain('kaeufer.name');
    expect(felder).toContain('verkaeufer.ustIdNr');
  });

  it('adds days across month and year ends and leap days', () => {
    expect(tagPlusTage('2026-12-25', 14)).toBe('2027-01-08');
    expect(tagPlusTage('2028-02-28', 1)).toBe('2028-02-29');
    expect(tagPlusTage('2026-03-01', -1)).toBe('2026-02-28');
  });
});
