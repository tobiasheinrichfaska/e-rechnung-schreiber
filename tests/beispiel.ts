import type { Rechnung } from '../src/typen.ts';

// Invented data only. IBANs are valid by checksum and belong to no one (test numbers).
export const IBAN_VEREIN = 'DE89370400440532013000';
export const IBAN_KAEUFER = 'DE02120300000000202051';

export function beispielRechnung(aenderung: Partial<Rechnung> = {}): Rechnung {
  return {
    nummer: 'R-2026-0001',
    datum: '2026-11-19',
    leistung: { art: 'zeitraum', von: '2026-10-01', bis: '2026-10-31' },
    faelligAm: '2026-12-03',
    waehrung: 'EUR',
    verkaeufer: {
      name: 'Bürgerverein Beispielstadt e. V.',
      anschrift: { strasse: 'Vereinsweg 1', plz: '12345', ort: 'Beispielstadt', land: 'DE' },
      steuernummer: '12/345/67890',
      registernummer: 'VR 1234',
      email: 'kasse@beispielverein.example',
    },
    kaeufer: {
      name: 'Musterfirma GmbH',
      anschrift: { strasse: 'Hauptstraße 5', plz: '54321', ort: 'Musterhausen', land: 'DE' },
    },
    positionen: [
      {
        bezeichnung: 'Saalmiete Vereinsheim',
        mengeTausendstel: 3000,
        einheit: 'HUR',
        einzelpreisCent: 2500,
        steuerkategorie: 'S',
        steuersatzHundertstel: 1900,
      },
      {
        bezeichnung: 'Werbeanzeige Vereinsheft',
        mengeTausendstel: 1000,
        einheit: 'C62',
        einzelpreisCent: 4990,
        steuerkategorie: 'S',
        steuersatzHundertstel: 700,
      },
    ],
    zahlung: { art: 'ueberweisung', konto: { iban: IBAN_VEREIN, bic: 'COBADEFFXXX' } },
    ...aenderung,
  };
}

export const GLAEUBIGER_ID = 'DE98ZZZ09999999999';

/** Variants that cover the tax categories, payment kinds and supply dates. */
export function beispielVarianten(): Record<string, Rechnung> {
  const basis = beispielRechnung();
  const pos = basis.positionen;
  return {
    'ueberweisung-mischsaetze': basis,
    'nur-steuernummer': beispielRechnung({
      verkaeufer: {
        name: basis.verkaeufer.name,
        anschrift: basis.verkaeufer.anschrift,
        steuernummer: '12/345/67890',
      },
    }),
    'lastschrift-ust-id': beispielRechnung({
      verkaeufer: {
        name: basis.verkaeufer.name,
        anschrift: basis.verkaeufer.anschrift,
        ustIdNr: 'DE123456789',
      },
      leistung: { art: 'tag', datum: '2026-11-15' },
      zahlung: {
        art: 'lastschrift',
        glaeubigerId: GLAEUBIGER_ID,
        mandatsreferenz: 'M-0001',
        kaeuferIban: IBAN_KAEUFER,
      },
      kaeufer: {
        ...basis.kaeufer,
        ustIdNr: 'DE987654321',
        email: 'buchhaltung@musterfirma.example',
        kaeuferReferenz: 'K-77',
      },
      hinweis: 'Vielen Dank für Ihre Unterstützung & Ihr Vertrauen <3',
    }),
    'kleinunternehmer-befreit': beispielRechnung({
      positionen: [
        {
          bezeichnung: 'Mitgliedsbeitrag 2026',
          mengeTausendstel: 1000,
          einheit: 'ANN',
          einzelpreisCent: 3600,
          steuerkategorie: 'E',
          steuersatzHundertstel: 0,
          befreiungsgrund: 'Kein Umsatzsteuerausweis wegen Kleinunternehmerregelung (§ 19 UStG)',
          befreiungscode: 'vatex-eu-132',
        },
      ],
    }),
    'nullsatz-und-befreit-gemischt': beispielRechnung({
      positionen: [
        pos[0] as NonNullable<(typeof pos)[0]>,
        {
          bezeichnung: 'Spende (kein Entgelt, Vereinsbeitrag)',
          mengeTausendstel: 2000,
          einheit: 'C62',
          einzelpreisCent: 1000,
          steuerkategorie: 'Z',
          steuersatzHundertstel: 0,
        },
        {
          bezeichnung: 'Vermietung Raum (steuerfrei)',
          mengeTausendstel: 1500,
          einheit: 'DAY',
          einzelpreisCent: 6000,
          steuerkategorie: 'E',
          steuersatzHundertstel: 0,
          befreiungsgrund: 'Steuerfrei nach § 4 Nr. 12 UStG',
        },
      ],
    }),
    'reverse-charge': beispielRechnung({
      verkaeufer: { ...basis.verkaeufer, ustIdNr: 'DE123456789' },
      kaeufer: { ...basis.kaeufer, ustIdNr: 'ATU12345678' },
      positionen: [
        {
          bezeichnung: 'Beratung',
          mengeTausendstel: 4000,
          einheit: 'HUR',
          einzelpreisCent: 9000,
          steuerkategorie: 'AE',
          steuersatzHundertstel: 0,
          befreiungsgrund: 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge)',
          befreiungscode: 'vatex-eu-ae',
        },
      ],
    }),
    'rundung-kleine-mengen': beispielRechnung({
      positionen: [
        {
          bezeichnung: 'Kopien',
          mengeTausendstel: 333000,
          einheit: 'C62',
          einzelpreisCent: 7,
          steuerkategorie: 'S',
          steuersatzHundertstel: 1900,
        },
        {
          bezeichnung: 'Porto',
          mengeTausendstel: 1500,
          einheit: 'C62',
          einzelpreisCent: 333,
          steuerkategorie: 'S',
          steuersatzHundertstel: 1900,
        },
        {
          bezeichnung: 'Buch',
          mengeTausendstel: 3000,
          einheit: 'C62',
          einzelpreisCent: 1233,
          steuerkategorie: 'S',
          steuersatzHundertstel: 700,
        },
      ],
    }),
  };
}
