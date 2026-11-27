import { describe, expect, it } from 'vitest';
import { rechnungPdfErzeugen, umbrechen } from '../src/pdf.ts';
import { beispielRechnung } from './beispiel.ts';
import { xmlLesen } from './xmlLesen.ts';

const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1');

/** Reads the cross-reference table and returns the objects (number → dictionary text and stream). */
function pdfLesen(bytes: Uint8Array) {
  const text = latin1(bytes);
  expect(text.startsWith('%PDF-1.7\n')).toBe(true);
  expect(text.endsWith('%%EOF\n')).toBe(true);
  const start = /startxref\n(\d+)\n%%EOF\n$/.exec(text);
  expect(start).not.toBeNull();
  const xrefAt = Number(start?.[1]);
  expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
  const kopf = /^xref\n0 (\d+)\n/.exec(text.slice(xrefAt));
  const anzahl = Number(kopf?.[1]);
  const zeilen = text
    .slice(xrefAt + (kopf?.[0].length ?? 0))
    .split('\n')
    .slice(0, anzahl);
  expect(zeilen[0]).toBe('0000000000 65535 f ');
  const objekte = new Map<number, { dict: string; strom?: Uint8Array }>();
  zeilen.slice(1).forEach((z, i) => {
    const nr = i + 1;
    const versatz = Number(z.slice(0, 10));
    expect(z.endsWith(' 00000 n ') || z.slice(10) === ' 00000 n ').toBe(true);
    // every offset points at "<n> 0 obj"
    expect(text.slice(versatz, versatz + `${nr} 0 obj\n`.length)).toBe(`${nr} 0 obj\n`);
    const ende = text.indexOf('\nendobj\n', versatz);
    const koerper = text.slice(versatz + `${nr} 0 obj\n`.length, ende);
    const s = koerper.indexOf('\nstream\n');
    if (s < 0) objekte.set(nr, { dict: koerper });
    else {
      const dict = koerper.slice(0, s);
      const laenge = Number(/\/Length (\d+)/.exec(dict)?.[1]);
      const von = versatz + `${nr} 0 obj\n`.length + s + '\nstream\n'.length;
      expect(text.slice(von + laenge, von + laenge + '\nendstream'.length)).toBe('\nendstream');
      objekte.set(nr, { dict, strom: bytes.subarray(von, von + laenge) });
    }
  });
  return { text, objekte, trailer: text.slice(text.indexOf('trailer\n')) };
}

describe('PDF with attached invoice XML', () => {
  const r = beispielRechnung();
  const pdf = rechnungPdfErzeugen(r);
  const datei = pdfLesen(pdf.bytes);

  it('is a structurally sound PDF: header, xref offsets, stream lengths, trailer', () => {
    expect(datei.trailer).toContain('/Root 1 0 R');
    expect(datei.trailer).toContain(`/Size ${datei.objekte.size + 1}`);
    expect(datei.objekte.get(1)?.dict).toContain('/Type /Catalog');
    expect(datei.objekte.get(2)?.dict).toContain('/Count 1');
  });

  it('attaches factur-x.xml: EmbeddedFile, Filespec, /AF, name tree', () => {
    const katalog = datei.objekte.get(1)?.dict ?? '';
    expect(katalog).toMatch(/\/AF \[\d+ 0 R\]/);
    expect(katalog).toContain('/Names << /EmbeddedFiles << /Names [(factur-x.xml) ');
    const spec = [...datei.objekte.values()].find((o) => o.dict.includes('/Type /Filespec'));
    expect(spec?.dict).toContain('/F (factur-x.xml)');
    expect(spec?.dict).toContain('/UF (factur-x.xml)');
    expect(spec?.dict).toContain('/AFRelationship /Alternative');
    const strom = /\/EF << \/F (\d+) 0 R/.exec(spec?.dict ?? '')?.[1];
    const eingebettet = datei.objekte.get(Number(strom));
    expect(eingebettet?.dict).toContain('/Type /EmbeddedFile');
    expect(eingebettet?.dict).toContain('/Subtype /text#2Fxml');
    expect(eingebettet?.dict).toContain(`/Size ${eingebettet?.strom?.byteLength}`);
  });

  it('the attached bytes are exactly the invoice XML and parse as XML', () => {
    const strom = [...datei.objekte.values()].find((o) =>
      o.dict.includes('/Type /EmbeddedFile'),
    )?.strom;
    expect(strom).toBeDefined();
    const xml = Buffer.from(strom ?? new Uint8Array()).toString('utf8');
    expect(xml).toBe(pdf.xml);
    expect(xml).toContain('Bürgerverein Beispielstadt');
    expect(xmlLesen(xml).name).toBe('rsm:CrossIndustryInvoice');
  });

  it('carries XMP metadata with the Factur-X extension and no PDF/A claim', () => {
    const xmp = Buffer.from(
      [...datei.objekte.values()].find((o) => o.dict.includes('/Type /Metadata'))?.strom ??
        new Uint8Array(),
    ).toString('utf8');
    expect(xmp).toContain('<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>');
    expect(xmp).toContain('<fx:DocumentType>INVOICE</fx:DocumentType>');
    expect(xmp).toContain('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>');
    expect(xmp).toContain('urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#');
    expect(
      xmlLesen(
        xmp
          .replace(/<\?xpacket[^>]*\?>/g, '')
          .replace(/<(\/?)(\w+):(\w+)/g, '<$1$2_$3')
          .replace(/ (\w+):(\w+)=/g, ' $1_$2='),
      ).name,
    ).toBe('x_xmpmeta');
    expect(datei.text).not.toContain('pdfaid');
    expect(datei.objekte.get(1)?.dict).toContain('/Metadata 6 0 R');
  });

  it('says honestly that it is not PDF/A-3', () => {
    expect(pdf.pdfA3).toBe(false);
  });

  it('shows the invoice data as text on the page', () => {
    const seite = latin1(
      [...datei.objekte.values()].find((o) => o.strom && latin1(o.strom).includes(' Tj'))?.strom ??
        new Uint8Array(),
    );
    for (const erwartet of [
      '(Rechnung R-2026-0001) Tj',
      '(Musterfirma GmbH) Tj',
      '(19.11.2026) Tj',
      '(Saalmiete Vereinsheim) Tj',
      '(142,64 EUR) Tj',
      '(Seite 1 von 1) Tj',
    ])
      expect(seite, erwartet).toContain(erwartet);
    expect(seite).toContain('\\344'); // „ä“ in WinAnsi as octal escape (Bürgerverein ü = \374)
    expect(seite).toContain('(B\\374rgerverein');
  });

  it('is identical for identical input (no clock, no random id)', () => {
    expect(
      Buffer.from(rechnungPdfErzeugen(beispielRechnung()).bytes).equals(Buffer.from(pdf.bytes)),
    ).toBe(true);
  });

  it('flows long invoices over several pages with a footer on each', () => {
    const p = beispielRechnung().positionen[0] as NonNullable<
      ReturnType<typeof beispielRechnung>['positionen'][0]
    >;
    const viele = rechnungPdfErzeugen(
      beispielRechnung({
        positionen: Array.from({ length: 45 }, (_, i) => ({
          ...p,
          bezeichnung: `Position ${i + 1} ${'sehr lang '.repeat(12)}`,
        })),
      }),
    );
    const d = pdfLesen(viele.bytes);
    const seiten = [...d.objekte.values()].filter((o) => o.dict.includes('/Type /Page '));
    expect(seiten.length).toBeGreaterThanOrEqual(3);
    expect(d.text).toContain(`(Seite ${seiten.length} von ${seiten.length}) Tj`);
    expect(d.text).toContain('(Seite 1 von');
    expect(d.objekte.get(2)?.dict).toContain(`/Count ${seiten.length}`);
    // positions on a later page too
    expect(d.text).toContain('(Position 45');
  });

  it('reports characters the standard font cannot show and writes them correctly into the XML', () => {
    const mitSonderzeichen = rechnungPdfErzeugen(beispielRechnung({ hinweis: 'Danke ✓ – 5 €' }));
    expect(mitSonderzeichen.ersetzteZeichen).toEqual(['✓']);
    expect(mitSonderzeichen.xml).toContain('Danke ✓ – 5 €');
    expect(pdf.ersetzteZeichen).toEqual([]);
  });

  it('refuses incomplete input like the XML writer', () => {
    expect(() => rechnungPdfErzeugen(beispielRechnung({ nummer: '' }))).toThrow(/unvollständig/);
  });
});

describe('line breaking', () => {
  it('breaks at spaces within the width and cuts words that are too long', () => {
    const zeilen = umbrechen('eins zwei drei vier fuenf sechs sieben', 10, 80);
    expect(zeilen.length).toBeGreaterThan(1);
    expect(zeilen.join(' ')).toBe('eins zwei drei vier fuenf sechs sieben');
    const lang = umbrechen('W'.repeat(60), 10, 100);
    expect(lang.length).toBeGreaterThan(2);
    expect(lang.join('')).toBe('W'.repeat(60));
    expect(umbrechen('a\nb', 10, 100)).toEqual(['a', 'b']);
    expect(umbrechen('', 10, 100)).toEqual(['']);
  });
});
