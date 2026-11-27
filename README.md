# e-rechnung-schreiber

**Status:** early (0.1.0), **not reviewed** (no security or specialist review); not published to npm. API names and messages are German.

Pure TypeScript library that writes e-invoices: profile **EN 16931** as UN/CEFACT Cross Industry Invoice
D16B XML (guideline `urn:cen.eu:en16931:2017`) and a PDF with the XML attached as `factur-x.xml`.
No dependencies, no UI, no DOM, no network.

- Amounts are integers (quantity in thousandths, amounts in cent, tax rate in hundredths of a percent;
  BigInt inside), rounded half away from zero; VAT is computed per breakdown line (BR-CO-17).
- `rechnungPruefen` checks the mandatory details (§ 14 UStG, EN 16931) and lists every problem.
- The input is the package's own types (`Rechnung`, `Formular`), never an application's data model.

## Example

```ts
import { ciiXmlErzeugen, rechnungPdfErzeugen, summenBerechnen } from 'e-rechnung-schreiber';

const xml = ciiXmlErzeugen(rechnung); // throws RechnungFehler listing every problem
const pdf = rechnungPdfErzeugen(rechnung); // PDF with the XML attached
const summen = summenBerechnen(rechnung.positionen);
```

## Limits

- The PDF carries the XML as attachment but is **not PDF/A-3**.
- Only the EN 16931 profile; no XRechnung CIUS, no other syntaxes.
- Not legal or tax advice.

## Tests

```bash
npm test
```

The tests include an XSD check of the generated XML with `xmllint`. The schema files are not part of
the package: point `ERECHNUNG_SCHEMA_PFAD` at a folder holding `schemas/factur-x-1.09.2-en16931/` and
`schemas/cii-d16b/`. Without `xmllint` or the schema files these tests are skipped (with `CI` set and
the schemas present, a missing `xmllint` fails the run instead).

## License

AGPLv3 (`LICENSE`) and a commercial license (`LICENSE_COMMERCIAL.md`).
