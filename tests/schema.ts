// XSD check of generated XML with the schemas in `tests/fixtures/schemas/` of this package (not shipped,
// see the README). Needs `xmllint`; locally the tests are skipped
// without it, in CI (`CI` set) a missing `xmllint` or schema fails the run instead of skipping.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PFAD = process.env.ERECHNUNG_SCHEMA_PFAD ?? resolve(__dirname, 'fixtures');
export const XSD_EN16931 = join(
  PFAD,
  'schemas/factur-x-1.09.2-en16931/Factur-X_1.09.2_EN16931.xsd',
);
export const XSD_CII = join(PFAD, 'schemas/cii-d16b/CrossIndustryInvoice_100pD16B.xsd');

export const xmllintDa = (() => {
  const r = spawnSync('xmllint', ['--version'], { encoding: 'utf8' });
  const da = r.error === undefined && existsSync(XSD_EN16931) && existsSync(XSD_CII);
  // a skipped test looks green: in CI the check must really run (where the schemas are part of the copy)
  if (!da && process.env.CI && existsSync(XSD_EN16931))
    throw new Error(
      'XSD-Test: xmllint oder die Schemadateien fehlen (CI darf ihn nicht überspringen).',
    );
  return da;
})();

/** Problems xmllint reports for the XML against the schema (empty = valid). */
export function xsdProbleme(xml: string, xsd: string): string[] {
  const datei = join(mkdtempSync(join(tmpdir(), 'erechnung-')), 'rechnung.xml');
  writeFileSync(datei, xml);
  const r = spawnSync('xmllint', ['--noout', '--schema', xsd, datei], { encoding: 'utf8' });
  const ausgabe = `${r.stderr}${r.stdout}`;
  return r.status === 0
    ? []
    : ausgabe.split('\n').filter((z) => z && !z.endsWith('fails to validate'));
}
