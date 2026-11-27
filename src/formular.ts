// The form of the invoice page as plain text fields, and its conversion into a `Rechnung`.
// Everything a person types stays text here; numbers are read exactly (no floats) and every
// reading problem is reported with the field it belongs to.
import { dezimalLesen } from './betrag.ts';
import type { Rechnung, Steuerkategorie } from './typen.ts';
import { rechnungPruefen } from './validierung.ts';
import type { Eingabefehler } from './validierung.ts';
import { tagPlusTage } from './tag.ts';
import type { Kaeufervorschlag, Vereinsdaten } from './vorlagen.ts';

export interface PositionFormular {
  bezeichnung: string;
  menge: string;
  einheit: string;
  einzelpreis: string;
  kategorie: Steuerkategorie;
  /** Percent as typed, e.g. `19` or `7`; only read for category S. */
  satz: string;
  befreiungsgrund: string;
  befreiungscode: string;
}

export interface Formular {
  nummer: string;
  datum: string;
  leistungArt: 'tag' | 'zeitraum';
  leistungTag: string;
  leistungVon: string;
  leistungBis: string;
  faelligAm: string;
  vName: string;
  vStrasse: string;
  vPlz: string;
  vOrt: string;
  vLand: string;
  vUstIdNr: string;
  vSteuernummer: string;
  vRegisternummer: string;
  vEmail: string;
  vTelefon: string;
  vAnsprechpartner: string;
  kName: string;
  kStrasse: string;
  kPlz: string;
  kOrt: string;
  kLand: string;
  kUstIdNr: string;
  kEmail: string;
  kReferenz: string;
  zahlungsart: 'ueberweisung' | 'lastschrift';
  iban: string;
  bic: string;
  glaeubigerId: string;
  mandatsreferenz: string;
  kaeuferIban: string;
  hinweis: string;
  zahlungsbedingungen: string;
  positionen: PositionFormular[];
}

export const leerePosition = (): PositionFormular => ({
  bezeichnung: '',
  menge: '1',
  einheit: 'C62',
  einzelpreis: '',
  kategorie: 'S',
  satz: '19',
  befreiungsgrund: '',
  befreiungscode: '',
});

/** An empty form for a day, pre-filled with the club's data (seller). */
export function leeresFormular(heute: string, verein?: Vereinsdaten): Formular {
  return {
    nummer: '',
    datum: heute,
    leistungArt: 'tag',
    leistungTag: heute,
    leistungVon: heute,
    leistungBis: heute,
    faelligAm: tagPlusTage(heute, 14),
    vName: verein?.name ?? '',
    vStrasse: verein?.strasse ?? '',
    vPlz: verein?.plz ?? '',
    vOrt: verein?.ort ?? '',
    vLand: 'DE',
    vUstIdNr: '',
    vSteuernummer: '',
    vRegisternummer: '',
    vEmail: verein?.email ?? '',
    vTelefon: '',
    vAnsprechpartner: '',
    kName: '',
    kStrasse: '',
    kPlz: '',
    kOrt: '',
    kLand: 'DE',
    kUstIdNr: '',
    kEmail: '',
    kReferenz: '',
    zahlungsart: 'ueberweisung',
    iban: verein?.iban ?? '',
    bic: verein?.bic ?? '',
    glaeubigerId: verein?.glaeubigerId ?? '',
    mandatsreferenz: '',
    kaeuferIban: '',
    hinweis: '',
    zahlungsbedingungen: '',
    positionen: [leerePosition()],
  };
}

/** Takes the buyer fields from a person (the person's mandate and account go to the debit fields). */
export function kaeuferUebernehmen(f: Formular, k: Kaeufervorschlag): Formular {
  return {
    ...f,
    kName: k.name,
    kStrasse: k.strasse,
    kPlz: k.plz,
    kOrt: k.ort,
    kLand: k.land,
    kEmail: k.email,
    kaeuferIban: k.iban,
    mandatsreferenz: k.mandatsreferenz,
  };
}

const opt = <K extends string>(schluessel: K, wert: string) =>
  (wert.trim() === '' ? {} : { [schluessel]: wert.trim() }) as { [P in K]?: string };

export interface Umwandlung {
  /** Set only when the form is complete and valid. */
  readonly rechnung?: Rechnung;
  readonly fehler: readonly Eingabefehler[];
}

/** Reads the form: number problems first, then the full validation of the invoice. */
export function rechnungAusFormular(f: Formular): Umwandlung {
  const fehler: Eingabefehler[] = [];
  const positionen = f.positionen.map((p, i) => {
    const nr = `Position ${i + 1}`;
    // „1.500“ would be read as 1,5 pieces: a dot followed by exactly three digits is ambiguous
    const mengeMehrdeutig = /^\d{1,3}(\.\d{3})+$/.test(p.menge.trim());
    const menge = mengeMehrdeutig ? undefined : dezimalLesen(p.menge, 3);
    const preis = dezimalLesen(p.einzelpreis, 2);
    const satz = p.kategorie === 'S' ? dezimalLesen(p.satz, 2) : 0;
    if (menge === undefined)
      fehler.push({
        feld: `positionen[${i}].menge`,
        meldung: mengeMehrdeutig
          ? `Menge (${nr}) ist mehrdeutig: bitte ein Komma als Dezimalzeichen und keine Tausenderpunkte schreiben.`
          : `Menge (${nr}) ist keine Zahl mit höchstens drei Nachkommastellen.`,
      });
    if (preis === undefined)
      fehler.push({
        feld: `positionen[${i}].einzelpreis`,
        meldung: `Einzelpreis (${nr}) ist keine Zahl mit höchstens zwei Nachkommastellen.`,
      });
    if (satz === undefined)
      fehler.push({
        feld: `positionen[${i}].steuersatz`,
        meldung: `Steuersatz (${nr}) ist keine Zahl mit höchstens zwei Nachkommastellen.`,
      });
    return {
      bezeichnung: p.bezeichnung,
      mengeTausendstel: menge ?? 0,
      einheit: p.einheit.trim().toUpperCase(),
      einzelpreisCent: preis ?? 0,
      steuerkategorie: p.kategorie,
      steuersatzHundertstel: satz ?? 0,
      // an exemption reason belongs to the categories that need one; a stale one from an earlier
      // choice (E switched to S) must not travel with a taxed position
      ...(p.kategorie === 'E' || p.kategorie === 'AE'
        ? {
            ...opt('befreiungsgrund', p.befreiungsgrund),
            ...opt('befreiungscode', p.befreiungscode),
          }
        : {}),
    };
  });
  const rechnung: Rechnung = {
    nummer: f.nummer.trim(),
    datum: f.datum,
    leistung:
      f.leistungArt === 'tag'
        ? { art: 'tag', datum: f.leistungTag }
        : { art: 'zeitraum', von: f.leistungVon, bis: f.leistungBis },
    faelligAm: f.faelligAm,
    waehrung: 'EUR',
    verkaeufer: {
      name: f.vName.trim(),
      anschrift: {
        strasse: f.vStrasse.trim(),
        plz: f.vPlz.trim(),
        ort: f.vOrt.trim(),
        land: f.vLand.trim().toUpperCase(),
      },
      ...opt('ustIdNr', f.vUstIdNr),
      ...opt('steuernummer', f.vSteuernummer),
      ...opt('registernummer', f.vRegisternummer),
      ...opt('email', f.vEmail),
      ...opt('telefon', f.vTelefon),
      ...opt('ansprechpartner', f.vAnsprechpartner),
    },
    kaeufer: {
      name: f.kName.trim(),
      anschrift: {
        strasse: f.kStrasse.trim(),
        plz: f.kPlz.trim(),
        ort: f.kOrt.trim(),
        land: f.kLand.trim().toUpperCase(),
      },
      ...opt('ustIdNr', f.kUstIdNr),
      ...opt('email', f.kEmail),
      ...opt('kaeuferReferenz', f.kReferenz),
    },
    positionen,
    zahlung:
      f.zahlungsart === 'ueberweisung'
        ? { art: 'ueberweisung', konto: { iban: f.iban.trim(), ...opt('bic', f.bic) } }
        : {
            art: 'lastschrift',
            glaeubigerId: f.glaeubigerId.trim(),
            mandatsreferenz: f.mandatsreferenz.trim(),
            kaeuferIban: f.kaeuferIban.trim(),
          },
    ...opt('hinweis', f.hinweis),
    ...opt('zahlungsbedingungen', f.zahlungsbedingungen),
  };
  // numbers that could not be read stand in as 0 above: report the other problems, not those twice
  const gelesen = new Set(fehler.map((x) => x.feld));
  const probleme = rechnungPruefen(rechnung).filter((x) => !gelesen.has(x.feld));
  const alle = [...fehler, ...probleme];
  return alle.length > 0 ? { fehler: alle } : { rechnung, fehler: [] };
}
