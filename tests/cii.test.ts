import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROFIL_KENNUNG, ciiXmlErzeugen } from '../src/cii.ts';
import { summenBerechnen } from '../src/berechnen.ts';
import { rechnungPdfErzeugen } from '../src/pdf.ts';
import { beispielRechnung, beispielVarianten, IBAN_VEREIN } from './beispiel.ts';
import { XSD_CII, XSD_EN16931, xmllintDa, xsdProbleme } from './schema.ts';
import { alle, erste, textVon, xmlLesen } from './xmlLesen.ts';
import type { Knoten } from './xmlLesen.ts';

const dec = (t: string | undefined) => {
  if (t === undefined || !/^-?\d+(\.\d{1,2})?$/.test(t)) throw new Error(`kein Betrag: ${t}`);
  return Math.round(Number(t) * 100);
};

/** The calculation rules BR-CO-10 … BR-CO-17 of EN 16931 on the XML, with exact cents. */
function rechenregeln(wurzel: Knoten): string[] {
  const fehler: string[] = [];
  const tx = 'rsm:SupplyChainTradeTransaction';
  const zeilen = alle(wurzel, `${tx}/ram:IncludedSupplyChainTradeLineItem`);
  const summe = (pfad: string) =>
    erste(
      wurzel,
      `${tx}/ram:ApplicableHeaderTradeSettlement/ram:SpecifiedTradeSettlementHeaderMonetarySummation/${pfad}`,
    )?.text;
  const zeilenSumme = zeilen.reduce(
    (s, z) =>
      s +
      dec(
        textVon(
          z,
          'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount',
        ),
      ),
    0,
  );
  if (dec(summe('ram:LineTotalAmount')) !== zeilenSumme) fehler.push('BR-CO-10');
  if (dec(summe('ram:TaxBasisTotalAmount')) !== dec(summe('ram:LineTotalAmount')))
    fehler.push('BR-CO-13');
  const steuern = alle(wurzel, `${tx}/ram:ApplicableHeaderTradeSettlement/ram:ApplicableTradeTax`);
  const steuerSumme = steuern.reduce((s, t) => s + dec(textVon(t, 'ram:CalculatedAmount')), 0);
  if (dec(summe('ram:TaxTotalAmount')) !== steuerSumme) fehler.push('BR-CO-14');
  if (dec(summe('ram:GrandTotalAmount')) !== dec(summe('ram:TaxBasisTotalAmount')) + steuerSumme)
    fehler.push('BR-CO-15');
  if (dec(summe('ram:DuePayableAmount')) !== dec(summe('ram:GrandTotalAmount')))
    fehler.push('BR-CO-16');
  for (const t of steuern) {
    const kategorie = textVon(t, 'ram:CategoryCode');
    const grund = dec(textVon(t, 'ram:BasisAmount'));
    const satz = Number(textVon(t, 'ram:RateApplicablePercent'));
    if (Math.abs(dec(textVon(t, 'ram:CalculatedAmount')) - (grund * satz) / 100) >= 1)
      fehler.push('BR-CO-17');
    // base = lines of this category and rate
    const basis = zeilen
      .filter(
        (z) =>
          textVon(z, 'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:CategoryCode') ===
            kategorie &&
          Number(
            textVon(
              z,
              'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:RateApplicablePercent',
            ),
          ) === satz,
      )
      .reduce(
        (s, z) =>
          s +
          dec(
            textVon(
              z,
              'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount',
            ),
          ),
        0,
      );
    if (basis !== grund) fehler.push(`BR-S-08(${kategorie} ${satz})`);
    if (kategorie !== 'S' && satz !== 0) fehler.push('BR-Z/E/AE-05');
    if (
      (kategorie === 'E' || kategorie === 'AE') &&
      !textVon(t, 'ram:ExemptionReason') &&
      !textVon(t, 'ram:ExemptionReasonCode')
    )
      fehler.push('BR-E-10');
  }
  return fehler;
}

describe('CII XML', () => {
  const xml = ciiXmlErzeugen(beispielRechnung());
  const w = xmlLesen(xml);

  it('is well-formed, UTF-8, with the CII namespaces and the EN 16931 guideline', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    expect(xml).not.toContain('<!DOCTYPE');
    expect(w.name).toBe('rsm:CrossIndustryInvoice');
    expect(w.attribute['xmlns:rsm']).toBe(
      'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
    );
    expect(w.attribute['xmlns:ram']).toBe(
      'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    );
    expect(w.attribute['xmlns:udt']).toBe(
      'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
    );
    expect(
      textVon(
        w,
        'rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID',
      ),
    ).toBe(PROFIL_KENNUNG);
    expect(PROFIL_KENNUNG).toBe('urn:cen.eu:en16931:2017');
  });

  it('puts the header terms in the XSD order', () => {
    expect(w.kinder.map((k) => k.name)).toEqual([
      'rsm:ExchangedDocumentContext',
      'rsm:ExchangedDocument',
      'rsm:SupplyChainTradeTransaction',
    ]);
    const tx = erste(w, 'rsm:SupplyChainTradeTransaction') as Knoten;
    expect(tx.kinder.map((k) => k.name)).toEqual([
      'ram:IncludedSupplyChainTradeLineItem',
      'ram:IncludedSupplyChainTradeLineItem',
      'ram:ApplicableHeaderTradeAgreement',
      'ram:ApplicableHeaderTradeDelivery',
      'ram:ApplicableHeaderTradeSettlement',
    ]);
    const abrechnung = erste(tx, 'ram:ApplicableHeaderTradeSettlement') as Knoten;
    expect(abrechnung.kinder.map((k) => k.name)).toEqual([
      'ram:PaymentReference',
      'ram:InvoiceCurrencyCode',
      'ram:SpecifiedTradeSettlementPaymentMeans',
      'ram:ApplicableTradeTax',
      'ram:ApplicableTradeTax',
      'ram:BillingSpecifiedPeriod',
      'ram:SpecifiedTradePaymentTerms',
      'ram:SpecifiedTradeSettlementHeaderMonetarySummation',
    ]);
  });

  it('writes the Pflichtangaben of § 14 Abs. 4 UStG', () => {
    const tx = 'rsm:SupplyChainTradeTransaction';
    expect(textVon(w, 'rsm:ExchangedDocument/ram:ID')).toBe('R-2026-0001');
    expect(textVon(w, 'rsm:ExchangedDocument/ram:TypeCode')).toBe('380');
    const datum = erste(w, 'rsm:ExchangedDocument/ram:IssueDateTime/udt:DateTimeString') as Knoten;
    expect(datum.attribute.format).toBe('102');
    expect(datum.text).toBe('20261119');
    const verkaeufer = `${tx}/ram:ApplicableHeaderTradeAgreement/ram:SellerTradeParty`;
    expect(textVon(w, `${verkaeufer}/ram:Name`)).toBe('Bürgerverein Beispielstadt e. V.');
    expect(textVon(w, `${verkaeufer}/ram:PostalTradeAddress/ram:LineOne`)).toBe('Vereinsweg 1');
    expect(textVon(w, `${verkaeufer}/ram:PostalTradeAddress/ram:PostcodeCode`)).toBe('12345');
    expect(textVon(w, `${verkaeufer}/ram:PostalTradeAddress/ram:CityName`)).toBe('Beispielstadt');
    expect(textVon(w, `${verkaeufer}/ram:PostalTradeAddress/ram:CountryID`)).toBe('DE');
    const kennungen = alle(w, `${verkaeufer}/ram:SpecifiedTaxRegistration/ram:ID`);
    expect(kennungen.map((k) => [k.attribute.schemeID, k.text])).toEqual([['FC', '12/345/67890']]);
    expect(
      textVon(w, `${tx}/ram:ApplicableHeaderTradeAgreement/ram:BuyerTradeParty/ram:Name`),
    ).toBe('Musterfirma GmbH');
    // time of supply as a period, VAT breakdown, positions
    expect(
      textVon(
        w,
        `${tx}/ram:ApplicableHeaderTradeSettlement/ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString`,
      ),
    ).toBe('20261001');
    expect(alle(w, `${tx}/ram:IncludedSupplyChainTradeLineItem`)).toHaveLength(2);
    const menge = erste(
      w,
      `${tx}/ram:IncludedSupplyChainTradeLineItem/ram:SpecifiedLineTradeDelivery/ram:BilledQuantity`,
    ) as Knoten;
    expect(menge.attribute.unitCode).toBe('HUR');
    expect(menge.text).toBe('3');
  });

  it('identifies the seller for BR-CO-26: BT-30 register number, else BT-31 VAT ID, else BT-29 from the tax number', () => {
    const vor = (r: ReturnType<typeof beispielRechnung>) =>
      erste(
        xmlLesen(ciiXmlErzeugen(r)),
        'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeAgreement/ram:SellerTradeParty',
      ) as Knoten;
    const b = beispielRechnung();
    const mitRegister = vor(b);
    expect(textVon(mitRegister, 'ram:SpecifiedLegalOrganization/ram:ID')).toBe('VR 1234');
    expect(erste(mitRegister, 'ram:ID')).toBeUndefined();
    const nurSteuernummer = vor(
      beispielRechnung({
        verkaeufer: {
          name: b.verkaeufer.name,
          anschrift: b.verkaeufer.anschrift,
          steuernummer: '12/345/67890',
        },
      }),
    );
    expect(textVon(nurSteuernummer, 'ram:ID')).toBe('12/345/67890');
    const mitUstId = vor(beispielVarianten()['lastschrift-ust-id'] ?? b);
    expect(erste(mitUstId, 'ram:ID')).toBeUndefined();
    expect(textVon(mitUstId, 'ram:SpecifiedTaxRegistration/ram:ID')).toBe('DE123456789');
  });

  it('writes amounts with two decimals, no exponent, dot as separator', () => {
    const betraege = [
      ...xml.matchAll(
        /<ram:(?:ChargeAmount|LineTotalAmount|CalculatedAmount|BasisAmount|TaxBasisTotalAmount|TaxTotalAmount|GrandTotalAmount|DuePayableAmount)[^>]*>([^<]*)</g,
      ),
    ].map((m) => m[1] as string);
    expect(betraege.length).toBeGreaterThan(8);
    for (const b of betraege) expect(b).toMatch(/^-?\d+\.\d{2}$/);
  });

  it('writes a direct debit with creditor ID, mandate reference and debited account', () => {
    const lastschrift = xmlLesen(
      ciiXmlErzeugen(beispielVarianten()['lastschrift-ust-id'] ?? beispielRechnung()),
    );
    const abr = erste(
      lastschrift,
      'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeSettlement',
    ) as Knoten;
    expect(textVon(abr, 'ram:CreditorReferenceID')).toBe('DE98ZZZ09999999999');
    expect(textVon(abr, 'ram:SpecifiedTradeSettlementPaymentMeans/ram:TypeCode')).toBe('59');
    expect(
      textVon(
        abr,
        'ram:SpecifiedTradeSettlementPaymentMeans/ram:PayerPartyDebtorFinancialAccount/ram:IBANID',
      ),
    ).toBe('DE02120300000000202051');
    expect(textVon(abr, 'ram:SpecifiedTradePaymentTerms/ram:DirectDebitMandateID')).toBe('M-0001');
    expect(textVon(abr, 'ram:PaymentReference')).toBeUndefined();
    // a supply on one day goes to the delivery block, not into a period
    expect(erste(abr, 'ram:BillingSpecifiedPeriod')).toBeUndefined();
    expect(
      textVon(
        lastschrift,
        'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeDelivery/ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime/udt:DateTimeString',
      ),
    ).toBe('20261115');
  });

  it('writes a transfer with IBAN and BIC of the seller', () => {
    const abr = erste(
      w,
      'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeSettlement',
    ) as Knoten;
    expect(textVon(abr, 'ram:SpecifiedTradeSettlementPaymentMeans/ram:TypeCode')).toBe('58');
    expect(
      textVon(
        abr,
        'ram:SpecifiedTradeSettlementPaymentMeans/ram:PayeePartyCreditorFinancialAccount/ram:IBANID',
      ),
    ).toBe(IBAN_VEREIN);
    expect(
      textVon(
        abr,
        'ram:SpecifiedTradeSettlementPaymentMeans/ram:PayeeSpecifiedCreditorFinancialInstitution/ram:BICID',
      ),
    ).toBe('COBADEFFXXX');
  });

  it('escapes markup characters in free text', () => {
    const x = ciiXmlErzeugen(beispielVarianten()['lastschrift-ust-id'] ?? beispielRechnung());
    expect(x).toContain('Unterstützung &amp; Ihr Vertrauen &lt;3');
    expect(textVon(xmlLesen(x), 'rsm:ExchangedDocument/ram:IncludedNote/ram:Content')).toBe(
      'Vielen Dank für Ihre Unterstützung & Ihr Vertrauen <3',
    );
  });

  it('is the same for the same input', () => {
    expect(ciiXmlErzeugen(beispielRechnung())).toBe(xml);
  });
});

describe('calculation rules on the generated XML (checker rules BR-CO-10 … 17)', () => {
  for (const [name, r] of Object.entries(beispielVarianten())) {
    it(`variant ${name}: sums match the XML`, () => {
      const x = ciiXmlErzeugen(r);
      expect(rechenregeln(xmlLesen(x))).toEqual([]);
      const s = summenBerechnen(r.positionen);
      const summe = textVon(
        xmlLesen(x),
        'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeSettlement/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:DuePayableAmount',
      );
      expect(dec(summe)).toBe(s.zahlbetragCent);
    });
  }

  it('the rule check itself catches a wrong total (guards the test)', () => {
    const falsch = ciiXmlErzeugen(beispielRechnung()).replace(
      '<ram:GrandTotalAmount>142.64<',
      '<ram:GrandTotalAmount>142.65<',
    );
    expect(rechenregeln(xmlLesen(falsch))).toContain('BR-CO-15');
  });
});

describe.skipIf(!xmllintDa)('XSD check against the schemas of the checker repo (xmllint)', () => {
  for (const [name, r] of Object.entries(beispielVarianten())) {
    it(`variant ${name} is valid against Factur-X 1.09.2 EN16931 and CII D16B`, () => {
      const x = ciiXmlErzeugen(r);
      expect(xsdProbleme(x, XSD_EN16931)).toEqual([]);
      expect(xsdProbleme(x, XSD_CII)).toEqual([]);
    });
  }

  it('the schema check itself catches a broken element order (guards the test)', () => {
    const x = ciiXmlErzeugen(beispielRechnung());
    const vertauscht = x
      .replace('<ram:TypeCode>380</ram:TypeCode>', '')
      .replace(
        '<ram:ID>R-2026-0001</ram:ID>',
        '<ram:ID>R-2026-0001</ram:ID>\n<ram:IssueDateTime/>',
      );
    expect(xsdProbleme(vertauscht, XSD_EN16931).length).toBeGreaterThan(0);
  });

  it('writes the variants to a folder when ERECHNUNG_AUSGABE is set (for the manual check with the checker)', () => {
    const ziel = process.env.ERECHNUNG_AUSGABE;
    if (!ziel) return;
    mkdirSync(ziel, { recursive: true });
    for (const [name, r] of Object.entries(beispielVarianten())) {
      writeFileSync(`${ziel}/${name}.xml`, ciiXmlErzeugen(r));
      writeFileSync(`${ziel}/${name}.pdf`, rechnungPdfErzeugen(r).bytes);
    }
  });
});
