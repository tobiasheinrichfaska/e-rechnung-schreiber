// Validation of the input: every Pflichtangabe of § 14 Abs. 4 UStG that an invoice of the writer
// carries, plus what EN 16931 needs on top. Returns all problems at once (German texts for the form).
// The IBAN check is a slim local one; a caller may add stricter checks of its own.
import { istTag } from './tag.ts';
import { summenBerechnen } from './berechnen.ts';
import type { Anschrift, Position, Rechnung } from './typen.ts';

export interface Eingabefehler {
  /** Path in the invoice, e.g. `verkaeufer.name` or `positionen[1].einheit`. */
  readonly feld: string;
  readonly meldung: string;
}

const IBAN_LAENGEN: Readonly<Record<string, number>> = {
  DE: 22,
  AT: 20,
  CH: 21,
  LU: 20,
  NL: 18,
  BE: 16,
  FR: 27,
  IT: 27,
  ES: 24,
  LI: 21,
  DK: 18,
  PL: 28,
};

/** Slim IBAN check: structure, known country length, ISO 7064 mod 97-10. */
export function ibanGueltig(eingabe: string): boolean {
  const iban = eingabe.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const soll = IBAN_LAENGEN[iban.slice(0, 2)];
  if (soll !== undefined && iban.length !== soll) return false;
  const umgestellt = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const zeichen of umgestellt) {
    const wert = /\d/.test(zeichen) ? zeichen : String(zeichen.charCodeAt(0) - 55);
    for (const ziffer of wert) rest = (rest * 10 + Number(ziffer)) % 97;
  }
  return rest === 1;
}

/** IBAN as stored in the XML: no blanks, upper case. */
export const ibanNormal = (iban: string) => iban.replace(/\s+/g, '').toUpperCase();

const BIC = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;
const UST_ID_DE = /^DE\d{9}$/;
const UST_ID_ANDERE = /^[A-Z]{2}[A-Z0-9+*.]{2,12}$/;
const GLAEUBIGER_ID = /^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/;
const MANDATSREFERENZ = /^[A-Za-z0-9+?/:().,' -]{1,35}$/;
// eslint-disable-next-line no-control-regex
const UNGUELTIGE_ZEICHEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/;

/** A half pair of UTF-16 (a lone surrogate) would silently become U+FFFD when the text is encoded. */
const EINZELNES_SURROGAT = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function ustIdGueltig(wert: string): boolean {
  const t = wert.replace(/\s+/g, '');
  return t.startsWith('DE') ? UST_ID_DE.test(t) : UST_ID_ANDERE.test(t);
}

export function steuernummerGueltig(wert: string): boolean {
  if (!/^[0-9/ ]+$/.test(wert)) return false;
  const ziffern = wert.replace(/\D/g, '').length;
  return ziffern >= 10 && ziffern <= 13;
}

/** Spaces removed — the form in which VAT numbers go into the XML. */
export const kennungNormal = (wert: string) => wert.replace(/\s+/g, '').toUpperCase();

const leer = (t: string | undefined) => t === undefined || t.trim() === '';

export function rechnungPruefen(r: Rechnung): Eingabefehler[] {
  const fehler: Eingabefehler[] = [];
  const f = (feld: string, meldung: string) => fehler.push({ feld, meldung });

  const text = (feld: string, wert: string | undefined, name: string, pflicht = true) => {
    if (leer(wert)) {
      if (pflicht) f(feld, `${name} fehlt.`);
      return;
    }
    if (wert && UNGUELTIGE_ZEICHEN.test(wert))
      f(feld, `${name} enthält ein unzulässiges Steuerzeichen.`);
    else if (wert && EINZELNES_SURROGAT.test(wert))
      f(feld, `${name} enthält ein ungültiges Unicode-Zeichen (halbes Zeichenpaar).`);
  };
  const anschrift = (pfad: string, a: Anschrift, wer: string) => {
    text(`${pfad}.strasse`, a.strasse, `Straße und Hausnummer (${wer})`);
    text(`${pfad}.plz`, a.plz, `Postleitzahl (${wer})`);
    text(`${pfad}.ort`, a.ort, `Ort (${wer})`);
    if (!/^[A-Z]{2}$/.test(a.land))
      f(`${pfad}.land`, `Land (${wer}): Zwei Großbuchstaben, z. B. DE.`);
  };
  const tag = (feld: string, wert: string, name: string) => {
    if (!istTag(wert)) f(feld, `${name} ist kein gültiger Kalendertag (JJJJ-MM-TT).`);
    return istTag(wert);
  };

  // header
  text('nummer', r.nummer, 'Rechnungsnummer');
  if (r.nummer.length > 60) f('nummer', 'Rechnungsnummer ist zu lang (höchstens 60 Zeichen).');
  const datumOk = tag('datum', r.datum, 'Rechnungsdatum');
  if (r.waehrung !== 'EUR') f('waehrung', 'Es wird nur die Währung EUR unterstützt.');
  if (r.leistung.art === 'tag') tag('leistung.datum', r.leistung.datum, 'Leistungsdatum');
  else {
    const vonOk = tag('leistung.von', r.leistung.von, 'Beginn des Leistungszeitraums');
    const bisOk = tag('leistung.bis', r.leistung.bis, 'Ende des Leistungszeitraums');
    if (vonOk && bisOk && r.leistung.von > r.leistung.bis)
      f('leistung.bis', 'Das Ende des Leistungszeitraums liegt vor dem Beginn.');
  }
  const faelligOk = tag('faelligAm', r.faelligAm, 'Fälligkeitsdatum');
  if (datumOk && faelligOk && r.faelligAm < r.datum)
    f('faelligAm', 'Das Fälligkeitsdatum liegt vor dem Rechnungsdatum.');
  text('hinweis', r.hinweis, 'Hinweis', false);
  text('zahlungsbedingungen', r.zahlungsbedingungen, 'Zahlungsbedingungen', false);

  // seller
  const v = r.verkaeufer;
  text('verkaeufer.name', v.name, 'Name des Verkäufers');
  anschrift('verkaeufer.anschrift', v.anschrift, 'Verkäufer');
  if (leer(v.ustIdNr) && leer(v.steuernummer))
    f(
      'verkaeufer.ustIdNr',
      'USt-IdNr. oder Steuernummer des Verkäufers fehlt (§ 14 Abs. 4 Nr. 2 UStG).',
    );
  if (!leer(v.ustIdNr) && !ustIdGueltig(v.ustIdNr ?? ''))
    f('verkaeufer.ustIdNr', 'USt-IdNr. des Verkäufers hat nicht die Form DE und neun Ziffern.');
  if (!leer(v.steuernummer) && !steuernummerGueltig(v.steuernummer ?? ''))
    f(
      'verkaeufer.steuernummer',
      'Steuernummer des Verkäufers: 10 bis 13 Ziffern, auch mit Schrägstrichen.',
    );
  text('verkaeufer.registernummer', v.registernummer, 'Registernummer', false);
  text('verkaeufer.email', v.email, 'E-Mail des Verkäufers', false);
  text('verkaeufer.telefon', v.telefon, 'Telefon des Verkäufers', false);
  text('verkaeufer.ansprechpartner', v.ansprechpartner, 'Ansprechpartner des Verkäufers', false);

  // buyer
  const k = r.kaeufer;
  text('kaeufer.name', k.name, 'Name des Käufers');
  anschrift('kaeufer.anschrift', k.anschrift, 'Käufer');
  if (!leer(k.ustIdNr) && !ustIdGueltig(k.ustIdNr ?? ''))
    f('kaeufer.ustIdNr', 'USt-IdNr. des Käufers hat nicht die Form DE und neun Ziffern.');
  text('kaeufer.kaeuferReferenz', k.kaeuferReferenz, 'Käuferreferenz', false);
  text('kaeufer.email', k.email, 'E-Mail des Käufers', false);

  // positions
  if (r.positionen.length === 0) f('positionen', 'Die Rechnung braucht mindestens eine Position.');
  r.positionen.forEach((p: Position, i) => {
    const pfad = `positionen[${i}]`;
    const nr = `Position ${i + 1}`;
    text(`${pfad}.bezeichnung`, p.bezeichnung, `Bezeichnung (${nr})`);
    if (!Number.isSafeInteger(p.mengeTausendstel) || p.mengeTausendstel <= 0)
      f(`${pfad}.menge`, `Menge (${nr}) muss größer als 0 sein, höchstens drei Nachkommastellen.`);
    if (!/^[A-Z0-9]{2,3}$/.test(p.einheit))
      f(`${pfad}.einheit`, `Einheit (${nr}): UN/ECE-Code aus zwei oder drei Zeichen, z. B. C62.`);
    if (!Number.isSafeInteger(p.einzelpreisCent) || p.einzelpreisCent < 0)
      f(
        `${pfad}.einzelpreis`,
        `Einzelpreis (${nr}) darf nicht negativ sein, höchstens zwei Nachkommastellen.`,
      );
    if (
      !Number.isSafeInteger(p.steuersatzHundertstel) ||
      p.steuersatzHundertstel < 0 ||
      p.steuersatzHundertstel > 10000
    )
      f(`${pfad}.steuersatz`, `Steuersatz (${nr}) muss zwischen 0 und 100 Prozent liegen.`);
    else if (p.steuerkategorie === 'S' && p.steuersatzHundertstel === 0)
      f(`${pfad}.steuersatz`, `Steuersatz (${nr}): Kategorie S braucht einen Satz über 0 Prozent.`);
    else if (p.steuerkategorie !== 'S' && p.steuersatzHundertstel !== 0)
      f(`${pfad}.steuersatz`, `Steuersatz (${nr}): Kategorie ${p.steuerkategorie} hat 0 Prozent.`);
    if (!['S', 'Z', 'E', 'AE'].includes(p.steuerkategorie))
      f(`${pfad}.steuerkategorie`, `Steuerkategorie (${nr}) ist unbekannt.`);
    if ((p.steuerkategorie === 'E' || p.steuerkategorie === 'AE') && leer(p.befreiungsgrund))
      f(
        `${pfad}.befreiungsgrund`,
        `Befreiungsgrund (${nr}) fehlt: bei Kategorie ${p.steuerkategorie} ist ein Hinweis auf die Steuerbefreiung nötig (§ 14 Abs. 4 Nr. 8 UStG).`,
      );
    if (
      (p.steuerkategorie === 'S' || p.steuerkategorie === 'Z') &&
      (p.befreiungsgrund || p.befreiungscode)
    )
      f(
        `${pfad}.befreiungsgrund`,
        `Befreiungsgrund (${nr}): bei Kategorie ${p.steuerkategorie} darf kein Befreiungsgrund oder -code stehen.`,
      );
    text(`${pfad}.befreiungsgrund`, p.befreiungsgrund, `Befreiungsgrund (${nr})`, false);
    if (p.befreiungscode && !/^vatex-[a-z0-9-]+$/i.test(p.befreiungscode))
      f(`${pfad}.befreiungscode`, `Befreiungscode (${nr}) hat nicht die Form vatex-….`);
    if (p.steuerkategorie === 'AE' && leer(k.ustIdNr))
      f(
        'kaeufer.ustIdNr',
        'Bei Steuerschuldnerschaft des Leistungsempfängers (AE) braucht der Käufer eine USt-IdNr.',
      );
  });
  // one reason per category and rate (the breakdown line carries a single one)
  const gruende = new Map<string, string>();
  r.positionen.forEach((p, i) => {
    if (p.steuerkategorie !== 'E' && p.steuerkategorie !== 'AE') return;
    const schluessel = p.steuerkategorie;
    const grund = `${p.befreiungsgrund ?? ''}|${p.befreiungscode ?? ''}`;
    const frueher = gruende.get(schluessel);
    if (frueher === undefined) gruende.set(schluessel, grund);
    else if (frueher !== grund)
      f(
        `positionen[${i}].befreiungsgrund`,
        `Position ${i + 1}: Alle Positionen der Kategorie ${p.steuerkategorie} brauchen denselben Befreiungsgrund.`,
      );
  });

  // payment
  const z = r.zahlung;
  if (z.art === 'ueberweisung') {
    if (!ibanGueltig(z.konto.iban)) f('zahlung.konto.iban', 'IBAN des Verkäufers ist ungültig.');
    if (!leer(z.konto.bic) && !BIC.test((z.konto.bic ?? '').replace(/\s+/g, '').toUpperCase()))
      f('zahlung.konto.bic', 'BIC des Verkäufers ist ungültig.');
  } else if (z.art === 'lastschrift') {
    if (
      !GLAEUBIGER_ID.test(kennungNormal(z.glaeubigerId)) ||
      (kennungNormal(z.glaeubigerId).startsWith('DE') &&
        kennungNormal(z.glaeubigerId).length !== 18)
    )
      f(
        'zahlung.glaeubigerId',
        'Gläubiger-ID ist ungültig (deutsche: 18 Zeichen, z. B. DE98ZZZ09999999999).',
      );
    if (!MANDATSREFERENZ.test(z.mandatsreferenz))
      f(
        'zahlung.mandatsreferenz',
        'Mandatsreferenz fehlt oder ist ungültig (1 bis 35 Zeichen des SEPA-Zeichensatzes).',
      );
    if (!ibanGueltig(z.kaeuferIban))
      f('zahlung.kaeuferIban', 'IBAN des Käufers (Lastschrift) ist ungültig.');
  } else {
    f('zahlung.art', 'Zahlungsart ist unbekannt.');
  }

  // amounts must stay exact integers (only when the inputs themselves are sound)
  if (fehler.length > 0) return fehler;
  try {
    const s = summenBerechnen(r.positionen);
    if (![s.nettoCent, s.steuerCent, s.bruttoCent].every(Number.isSafeInteger))
      f('positionen', 'Die Beträge sind zu groß.');
  } catch {
    f('positionen', 'Die Beträge konnten nicht berechnet werden.');
  }
  return fehler;
}
