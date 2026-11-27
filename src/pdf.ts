// A minimal PDF writer for the invoice: A4 text layout in the standard font Helvetica, the
// invoice XML attached as `factur-x.xml` (EmbeddedFile, /AF with relationship Alternative, entry in
// the EmbeddedFiles name tree) and XMP metadata with the Factur-X extension (ZUGFeRD hybrid).
//
// HONEST STATUS: this is NOT PDF/A-3. PDF/A requires every font to be embedded (the 14 standard
// fonts are not), an output intent with an ICC profile and a PDF/A identification in the XMP. None
// of that is written, and no PDF/A validator was available to check a try. The file therefore
// carries no `pdfaid` claim; `RechnungPdf.pdfA3` is always `false`. The invoice data readers use
// is the attached XML, which every ZUGFeRD/Factur-X reader (and the checker) takes from the PDF.
import { centDeutsch, mengeDeutsch, satzText } from './betrag.ts';
import { summenBerechnen } from './berechnen.ts';
import { ciiXmlErzeugen, PROFIL_KENNUNG, zahlungsbedingungenText } from './cii.ts';
import { EINHEITEN } from './typen.ts';
import type { Rechnung } from './typen.ts';

export interface PdfAnhang {
  readonly name: string;
  readonly bytes: Uint8Array;
  /** e.g. `text/xml` */
  readonly mime: string;
  readonly beziehung: 'Alternative' | 'Data' | 'Source' | 'Supplement' | 'Unspecified';
  readonly beschreibung: string;
}

export interface RechnungPdf {
  readonly bytes: Uint8Array;
  /** Always `false`: the file is a plain PDF with an attached XML, see the head of this file. */
  readonly pdfA3: false;
  /** The XML that is attached (same text as `ciiXmlErzeugen`). */
  readonly xml: string;
  /** Characters the standard font cannot show (printed as `?`; the XML holds them correctly). */
  readonly ersetzteZeichen: readonly string[];
}

// ---- text and fonts ---------------------------------------------------------------------------

const WIN_ANSI: Readonly<Record<string, number>> = {
  '€': 0x80,
  '‚': 0x82,
  '„': 0x84,
  '…': 0x85,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '–': 0x96,
  '—': 0x97,
};

/** Helvetica advance widths (1/1000 em) for the printable ASCII range 32..126. */
const HELV_ASCII = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const HELV_SONDER: Readonly<Record<string, number>> = {
  Ä: 667,
  Ö: 778,
  Ü: 722,
  ä: 556,
  ö: 556,
  ü: 556,
  ß: 611,
  '€': 556,
  '·': 278,
  '–': 556,
  '—': 1000,
  '§': 556,
  '„': 333,
  '“': 333,
  '”': 333,
  '’': 222,
};

function breite(text: string, groesse: number): number {
  let summe = 0;
  for (const c of text) {
    const code = c.charCodeAt(0);
    summe += code >= 32 && code <= 126 ? (HELV_ASCII[code - 32] ?? 556) : (HELV_SONDER[c] ?? 556);
  }
  return (summe * groesse) / 1000;
}

function winAnsi(text: string, ersetzt: Set<string>): Uint8Array {
  return Uint8Array.from(text, (c) => {
    const code = c.charCodeAt(0);
    if ((code >= 32 && code < 0x7f) || (code >= 0xa0 && code <= 0xff)) return code;
    const sonder = WIN_ANSI[c];
    if (sonder !== undefined) return sonder;
    if (c === '\n' || c === '\t') return 0x20;
    ersetzt.add(c);
    return 0x3f;
  });
}

const literal = (bytes: Uint8Array): string => {
  let s = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += `\\${String.fromCharCode(b)}`;
    else if (b < 32 || b > 126) s += `\\${b.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(b);
  }
  return `${s})`;
};

/** A text string for the document information: ASCII as is, else UTF-16BE with byte order mark. */
function pdfText(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text)) return literal(Uint8Array.from(text, (c) => c.charCodeAt(0)));
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex.toUpperCase()}>`;
}

const pdfName = (t: string) =>
  `/${t.replace(/[^A-Za-z0-9.-]/g, (c) => `#${c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()}`)}`;

const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
const zahl = (n: number) => String(Math.round(n * 100) / 100);

// ---- page layout ------------------------------------------------------------------------------

interface Seite {
  readonly befehle: string[];
}

class Zeichner {
  readonly seiten: Seite[] = [];
  readonly ersetzt = new Set<string>();
  private aktuell!: Seite;
  constructor() {
    this.neueSeite();
  }
  aufSeite(n: number): void {
    const seite = this.seiten[n];
    if (seite) this.aktuell = seite;
  }
  neueSeite(): void {
    this.aktuell = { befehle: [] };
    this.seiten.push(this.aktuell);
  }
  /** Text at (x, y) from the bottom left; `rechts`: x is the right edge. */
  text(
    x: number,
    y: number,
    text: string,
    optionen: { groesse?: number; fett?: boolean; rechts?: boolean; grau?: boolean } = {},
  ): void {
    const groesse = optionen.groesse ?? 10;
    const links = optionen.rechts ? x - breite(text, groesse) * (optionen.fett ? 1.08 : 1) : x;
    const bytes = winAnsi(text, this.ersetzt);
    this.aktuell.befehle.push(
      `BT ${optionen.grau ? '0.35 g' : '0 g'} /${optionen.fett ? 'F2' : 'F1'} ${zahl(groesse)} Tf ${zahl(links)} ${zahl(y)} Td ${literal(bytes)} Tj ET`,
    );
  }
  linie(x1: number, y1: number, x2: number, y2: number, dicke = 0.5): void {
    this.aktuell.befehle.push(
      `0 G ${zahl(dicke)} w ${zahl(x1)} ${zahl(y1)} m ${zahl(x2)} ${zahl(y2)} l S`,
    );
  }
}

/** Breaks text into lines of at most `maxBreite` points (Helvetica). */
export function umbrechen(text: string, groesse: number, maxBreite: number): string[] {
  const zeilen: string[] = [];
  for (const absatz of text.split(/\r?\n/)) {
    let zeile = '';
    for (const wort of absatz.split(/\s+/).filter(Boolean)) {
      let teil = wort;
      while (breite(teil, groesse) > maxBreite) {
        // a single word longer than the line: cut it
        let n = teil.length;
        while (n > 1 && breite(teil.slice(0, n), groesse) > maxBreite) n--;
        if (zeile) {
          zeilen.push(zeile);
          zeile = '';
        }
        zeilen.push(teil.slice(0, n));
        teil = teil.slice(n);
      }
      const probe = zeile ? `${zeile} ${teil}` : teil;
      if (zeile && breite(probe, groesse) > maxBreite) {
        zeilen.push(zeile);
        zeile = teil;
      } else zeile = probe;
    }
    zeilen.push(zeile);
  }
  return zeilen;
}

const tagDeutsch = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
const einheitName = (code: string) => EINHEITEN.find((e) => e.code === code)?.name ?? code;
const kategorieText = (k: string) =>
  k === 'S' ? 'USt' : k === 'Z' ? '0 %' : k === 'E' ? 'steuerfrei' : 'Reverse Charge';

const LINKS = 56;
const RECHTS = 539;
const OBEN = 800;
const UNTEN_TEXT = 96;

function seiteZeichnen(r: Rechnung): Zeichner {
  const z = new Zeichner();
  const s = summenBerechnen(r.positionen);
  const v = r.verkaeufer;
  const k = r.kaeufer;
  const ort = (a: { plz: string; ort: string }) => `${a.plz} ${a.ort}`;

  // sender and recipient
  z.text(LINKS, OBEN, v.name, { groesse: 14, fett: true });
  z.text(LINKS, OBEN - 14, v.anschrift.strasse, { groesse: 9, grau: true });
  z.text(LINKS, OBEN - 25, ort(v.anschrift), { groesse: 9, grau: true });
  z.text(LINKS, 726, `${v.name} · ${v.anschrift.strasse} · ${ort(v.anschrift)}`, {
    groesse: 7,
    grau: true,
  });
  z.linie(LINKS, 723, LINKS + 240, 723, 0.3);
  let y = 708;
  for (const zeile of [
    k.name,
    k.anschrift.strasse,
    ort(k.anschrift),
    k.anschrift.land !== 'DE' ? k.anschrift.land : '',
  ]) {
    if (!zeile) continue;
    z.text(LINKS, y, zeile, { groesse: 10.5 });
    y -= 13;
  }

  // data block on the right
  const angaben: [string, string][] = [
    ['Rechnungsnummer', r.nummer],
    ['Rechnungsdatum', tagDeutsch(r.datum)],
    [
      r.leistung.art === 'tag' ? 'Leistungsdatum' : 'Leistungszeitraum',
      r.leistung.art === 'tag'
        ? tagDeutsch(r.leistung.datum)
        : `${tagDeutsch(r.leistung.von)} – ${tagDeutsch(r.leistung.bis)}`,
    ],
    ['Fällig am', tagDeutsch(r.faelligAm)],
  ];
  if (k.kaeuferReferenz) angaben.push(['Ihre Referenz', k.kaeuferReferenz]);
  let ya = 708;
  for (const [name, wert] of angaben) {
    z.text(330, ya, name, { groesse: 8.5, grau: true });
    z.text(RECHTS, ya, wert, { groesse: 10, rechts: true });
    ya -= 14;
  }

  // title
  z.text(LINKS, 612, `Rechnung ${r.nummer}`, { groesse: 16, fett: true });

  // table
  const SP = {
    pos: LINKS,
    bez: LINKS + 24,
    menge: 340,
    einheit: 346,
    preis: 456,
    ust: 480,
    netto: RECHTS,
  };
  const kopf = (yy: number) => {
    z.text(SP.pos, yy, 'Pos.', { groesse: 8.5, fett: true });
    z.text(SP.bez, yy, 'Bezeichnung', { groesse: 8.5, fett: true });
    z.text(SP.menge, yy, 'Menge', { groesse: 8.5, fett: true, rechts: true });
    z.text(SP.einheit, yy, 'Einheit', { groesse: 8.5, fett: true });
    z.text(SP.preis, yy, 'Einzelpreis', { groesse: 8.5, fett: true, rechts: true });
    z.text(SP.ust, yy, 'USt', { groesse: 8.5, fett: true });
    z.text(SP.netto, yy, 'Netto', { groesse: 8.5, fett: true, rechts: true });
    z.linie(LINKS, yy - 4, RECHTS, yy - 4);
  };
  y = 586;
  kopf(y);
  y -= 18;
  r.positionen.forEach((p, i) => {
    const zeilen = umbrechen(p.bezeichnung.trim(), 9.5, SP.menge - SP.bez - 60);
    if (y - zeilen.length * 12 < UNTEN_TEXT) {
      z.neueSeite();
      z.text(LINKS, OBEN, `Rechnung ${r.nummer} – Fortsetzung`, { groesse: 11, fett: true });
      y = OBEN - 30;
      kopf(y);
      y -= 18;
    }
    z.text(SP.pos, y, String(i + 1), { groesse: 9.5 });
    zeilen.forEach((t, n) => z.text(SP.bez, y - n * 12, t, { groesse: 9.5 }));
    z.text(SP.menge, y, mengeDeutsch(p.mengeTausendstel), { groesse: 9.5, rechts: true });
    z.text(SP.einheit, y, einheitName(p.einheit), { groesse: 8.5 });
    z.text(SP.preis, y, centDeutsch(p.einzelpreisCent), { groesse: 9.5, rechts: true });
    z.text(
      SP.ust,
      y,
      p.steuerkategorie === 'S'
        ? `${satzText(p.steuersatzHundertstel).replace('.', ',')} %`
        : kategorieText(p.steuerkategorie),
      { groesse: 8.5 },
    );
    z.text(SP.netto, y, centDeutsch(s.positionenCent[i] ?? 0), { groesse: 9.5, rechts: true });
    y -= zeilen.length * 12 + 4;
  });

  // totals
  const brauchtPlatz = (zeilen: number) => {
    if (y - zeilen * 14 < UNTEN_TEXT) {
      z.neueSeite();
      y = OBEN - 10;
    }
  };
  brauchtPlatz(6 + s.aufschluesselung.length);
  z.linie(LINKS, y + 6, RECHTS, y + 6);
  y -= 8;
  const summe = (name: string, wert: string, fett = false) => {
    z.text(430, y, name, { groesse: 9.5, fett, rechts: true });
    z.text(RECHTS, y, wert, { groesse: 9.5, fett, rechts: true });
    y -= 14;
  };
  summe('Summe netto', `${centDeutsch(s.nettoCent)} EUR`);
  for (const a of s.aufschluesselung) {
    const satz = `${satzText(a.satzHundertstel).replace('.', ',')} %`;
    summe(
      a.kategorie === 'S'
        ? `Umsatzsteuer ${satz} auf ${centDeutsch(a.grundCent)}`
        : `Umsatzsteuer ${satz} (${kategorieText(a.kategorie)}) auf ${centDeutsch(a.grundCent)}`,
      `${centDeutsch(a.steuerCent)} EUR`,
    );
  }
  z.linie(300, y + 10.5, RECHTS, y + 10.5);
  y -= 4;
  summe('Rechnungsbetrag brutto', `${centDeutsch(s.bruttoCent)} EUR`, true);
  summe('Zahlbetrag', `${centDeutsch(s.zahlbetragCent)} EUR`, true);

  // tax exemption notes, free note and payment
  y -= 8;
  const absatz = (text: string, fett = false) => {
    for (const t of umbrechen(text, 9, RECHTS - LINKS)) {
      brauchtPlatz(1);
      z.text(LINKS, y, t, { groesse: 9, fett });
      y -= 12;
    }
  };
  for (const a of s.aufschluesselung) {
    if (a.befreiungsgrund)
      absatz(`Steuerbefreiung (${kategorieText(a.kategorie)}): ${a.befreiungsgrund.trim()}`);
  }
  if (r.hinweis?.trim()) absatz(r.hinweis.trim());
  y -= 4;
  absatz('Zahlung', true);
  absatz(zahlungsbedingungenText(r));
  if (r.zahlung.art === 'ueberweisung') {
    absatz(
      `IBAN ${ibanGruppen(r.zahlung.konto.iban)}${r.zahlung.konto.bic?.trim() ? ` · BIC ${r.zahlung.konto.bic.trim().toUpperCase()}` : ''} · Verwendungszweck ${r.nummer}`,
    );
  } else {
    absatz(
      `SEPA-Lastschrift · Gläubiger-ID ${r.zahlung.glaeubigerId.trim().toUpperCase()} · Mandatsreferenz ${r.zahlung.mandatsreferenz.trim()} · Konto ${ibanGruppen(r.zahlung.kaeuferIban)}`,
    );
  }

  // footer on every page
  const fuss = [
    v.name,
    v.ustIdNr?.trim() ? `USt-IdNr. ${v.ustIdNr.trim()}` : '',
    v.steuernummer?.trim() ? `Steuernummer ${v.steuernummer.trim()}` : '',
    v.registernummer?.trim() ? v.registernummer.trim() : '',
  ]
    .filter(Boolean)
    .join(' · ');
  z.seiten.forEach((_, n) => {
    z.aufSeite(n);
    z.linie(LINKS, 58, RECHTS, 58, 0.3);
    z.text(LINKS, 46, fuss, { groesse: 7.5, grau: true });
    z.text(
      LINKS,
      36,
      'Die strukturierten Rechnungsdaten (ZUGFeRD/Factur-X, Profil EN 16931) sind als factur-x.xml angehängt.',
      { groesse: 6.5, grau: true },
    );
    z.text(RECHTS, 46, `Seite ${n + 1} von ${z.seiten.length}`, {
      groesse: 7.5,
      grau: true,
      rechts: true,
    });
  });
  return z;
}

const ibanGruppen = (iban: string) =>
  iban
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})/g, '$1 ')
    .trim();

// ---- file structure ---------------------------------------------------------------------------

/** 16 stable bytes for the trailer /ID (the same invoice gives the same file). */
function kennung(text: string): string {
  let h = [0x811c9dc5, 0x01000193, 0xdeadbeef, 0x12345678];
  for (let i = 0; i < text.length; i++) {
    h = h.map((x, n) => Math.imul(x ^ (text.charCodeAt(i) + n), 0x01000193) >>> 0);
  }
  return h
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('')
    .toUpperCase();
}

const xmlMaskiert = (t: string) =>
  t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c);

/** XMP packet: document description and the Factur-X extension (no PDF/A identification, see top). */
function xmpPaket(titel: string, erstellt: string, vonName: string): string {
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlMaskiert(titel)}</rdf:li></rdf:Alt></dc:title>
      <dc:creator><rdf:Seq><rdf:li>${xmlMaskiert(vonName)}</rdf:li></rdf:Seq></dc:creator>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
      <pdf:Producer>e-rechnung-schreiber</pdf:Producer>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
      <xmp:CreatorTool>e-rechnung-schreiber</xmp:CreatorTool>
      <xmp:CreateDate>${erstellt}</xmp:CreateDate>
      <xmp:ModifyDate>${erstellt}</xmp:ModifyDate>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
      <fx:DocumentType>INVOICE</fx:DocumentType>
      <fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>
      <fx:Version>1.0</fx:Version>
      <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

export interface PdfDatei {
  /** Pages: content stream text per page. */
  readonly seiten: readonly Uint8Array[];
  readonly anhaenge: readonly PdfAnhang[];
  readonly titel: string;
  readonly autor: string;
  /** `JJJJ-MM-TT` — creation date written into the file (no clock inside: same input, same file). */
  readonly erstelltAm: string;
  readonly xmp: string;
  readonly idText: string;
}

/** Writes the PDF file structure: catalog, pages, fonts, metadata, attachments, xref. */
export function pdfSchreiben(d: PdfDatei): Uint8Array {
  const objekte: (string | Uint8Array)[][] = [];
  const neu = (teile: (string | Uint8Array)[]) => {
    objekte.push(teile);
    return objekte.length;
  };
  // fixed numbers: 1 catalog, 2 pages, 3 Helvetica, 4 Helvetica-Bold, 5 info, 6 XMP
  objekte.length = 6;
  const dateien = d.anhaenge.map((a) => {
    const strom = neu([
      `<< /Type /EmbeddedFile /Subtype ${pdfName(a.mime)} /Params << /Size ${a.bytes.byteLength} /ModDate (D:${d.erstelltAm.replace(/-/g, '')}000000Z) >> /Length ${a.bytes.byteLength} >>\nstream\n`,
      a.bytes,
      '\nendstream',
    ]);
    const name = literal(latin1(a.name));
    const spec = neu([
      `<< /Type /Filespec /F ${name} /UF ${name} /Desc ${pdfText(a.beschreibung)} /AFRelationship /${a.beziehung} /EF << /F ${strom} 0 R /UF ${strom} 0 R >> >>`,
    ]);
    return { spec, name };
  });
  const seitenIds: number[] = [];
  for (const inhalt of d.seiten) {
    const inhaltId = neu([`<< /Length ${inhalt.byteLength} >>\nstream\n`, inhalt, '\nendstream']);
    seitenIds.push(
      neu([
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${inhaltId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`,
      ]),
    );
  }
  const xmpBytes = new TextEncoder().encode(d.xmp);
  objekte[0] = [
    `<< /Type /Catalog /Pages 2 0 R /Metadata 6 0 R /Lang (de-DE) /AF [${dateien.map((f) => `${f.spec} 0 R`).join(' ')}] /Names << /EmbeddedFiles << /Names [${dateien.map((f) => `${f.name} ${f.spec} 0 R`).join(' ')}] >> >> >>`,
  ];
  objekte[1] = [
    `<< /Type /Pages /Kids [${seitenIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${seitenIds.length} >>`,
  ];
  objekte[2] = [
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  objekte[3] = [
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  const datum = `D:${d.erstelltAm.replace(/-/g, '')}000000Z`;
  objekte[4] = [
    `<< /Title ${pdfText(d.titel)} /Author ${pdfText(d.autor)} /Producer (e-rechnung-schreiber) /CreationDate (${datum}) /ModDate (${datum}) >>`,
  ];
  objekte[5] = [
    `<< /Type /Metadata /Subtype /XML /Length ${xmpBytes.byteLength} >>\nstream\n`,
    xmpBytes,
    '\nendstream',
  ];

  const stuecke: Uint8Array[] = [latin1('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n')];
  let versatz = stuecke[0]?.byteLength ?? 0;
  const versaetze: number[] = [];
  objekte.forEach((teile, i) => {
    versaetze.push(versatz);
    for (const teil of [`${i + 1} 0 obj\n`, ...teile, '\nendobj\n']) {
      const b = typeof teil === 'string' ? latin1(teil) : teil;
      stuecke.push(b);
      versatz += b.byteLength;
    }
  });
  const xref =
    `xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n` +
    versaetze.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R /Info 5 0 R /ID [<${d.idText}> <${d.idText}>] >>\nstartxref\n${versatz}\n%%EOF\n`;
  stuecke.push(latin1(xref));
  const aus = new Uint8Array(stuecke.reduce((n, c) => n + c.byteLength, 0));
  let an = 0;
  for (const c of stuecke) {
    aus.set(c, an);
    an += c.byteLength;
  }
  return aus;
}

/**
 * The invoice as PDF with the invoice XML attached (ZUGFeRD hybrid, profile EN 16931). Throws
 * `RechnungFehler` for incomplete input (like `ciiXmlErzeugen`). NOT PDF/A-3, see the file head.
 */
export function rechnungPdfErzeugen(r: Rechnung): RechnungPdf {
  const xml = ciiXmlErzeugen(r);
  const z = seiteZeichnen(r);
  const xmlBytes = new TextEncoder().encode(xml);
  const titel = `Rechnung ${r.nummer}`;
  const bytes = pdfSchreiben({
    seiten: z.seiten.map((s) => winAnsiBefehle(s.befehle)),
    anhaenge: [
      {
        name: 'factur-x.xml',
        bytes: xmlBytes,
        mime: 'text/xml',
        beziehung: 'Alternative',
        beschreibung: `Factur-X/ZUGFeRD-Rechnungsdaten (${PROFIL_KENNUNG})`,
      },
    ],
    titel,
    autor: r.verkaeufer.name,
    erstelltAm: r.datum,
    xmp: xmpPaket(titel, `${r.datum}T00:00:00Z`, r.verkaeufer.name),
    idText: kennung(`${r.nummer}|${r.datum}|${xml.length}`),
  });
  return { bytes, pdfA3: false, xml, ersetzteZeichen: [...z.ersetzt] };
}

const winAnsiBefehle = (befehle: readonly string[]) => latin1(befehle.join('\n'));
