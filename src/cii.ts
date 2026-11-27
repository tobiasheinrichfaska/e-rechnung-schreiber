// Writes the invoice as UN/CEFACT Cross Industry Invoice D16B in the Factur-X / ZUGFeRD profile
// EN 16931 („COMFORT“): guideline `urn:cen.eu:en16931:2017`. Element order follows the FeRD XSD
// (Factur-X 1.09.2 EN16931). Dates in format 102 (`JJJJMMTT`), amounts with two decimals.
import { centDeutsch, centText, mengeText, satzText } from './betrag.ts';
import { summenBerechnen } from './berechnen.ts';
import type { Anschrift, Rechnung, Steueraufschluesselung } from './typen.ts';
import { ibanNormal, kennungNormal, rechnungPruefen } from './validierung.ts';
import type { Eingabefehler } from './validierung.ts';

export const PROFIL_KENNUNG = 'urn:cen.eu:en16931:2017';

/** Raised when the input is incomplete; `fehler` lists every problem. */
export class RechnungFehler extends Error {
  constructor(readonly fehler: readonly Eingabefehler[]) {
    super(`Rechnung unvollständig: ${fehler.map((f) => f.meldung).join(' ')}`);
  }
}

type Kind = string | Knoten;
interface Knoten {
  readonly name: string;
  readonly attribute: readonly [string, string][];
  readonly kinder: readonly Kind[];
}
const el = (
  name: string,
  kinder: readonly (Kind | false | undefined)[] | string,
  ...attribute: [string, string][]
): Knoten => ({
  name,
  attribute,
  kinder:
    typeof kinder === 'string'
      ? [kinder]
      : kinder.filter((k): k is Kind => k !== false && k !== undefined),
});

const maskiert = (t: string) =>
  t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

function ausgeben(k: Knoten, tiefe: number): string {
  const rand = '  '.repeat(tiefe);
  const attr = k.attribute.map(([n, w]) => ` ${n}="${maskiert(w)}"`).join('');
  if (k.kinder.length === 0) return `${rand}<${k.name}${attr}/>`;
  if (k.kinder.every((c) => typeof c === 'string'))
    return `${rand}<${k.name}${attr}>${maskiert(k.kinder.join(''))}</${k.name}>`;
  const innen = k.kinder
    .map((c) => (typeof c === 'string' ? `${rand}  ${maskiert(c)}` : ausgeben(c, tiefe + 1)))
    .join('\n');
  return `${rand}<${k.name}${attr}>\n${innen}\n${rand}</${k.name}>`;
}

const datum102 = (tag: string) =>
  el('udt:DateTimeString', tag.replace(/-/g, ''), ['format', '102']);

const adresse = (a: Anschrift) =>
  el('ram:PostalTradeAddress', [
    el('ram:PostcodeCode', a.plz.trim()),
    el('ram:LineOne', a.strasse.trim()),
    el('ram:CityName', a.ort.trim()),
    el('ram:CountryID', a.land),
  ]);

const ausgefuellt = (t: string | undefined): t is string => t !== undefined && t.trim() !== '';

/** The payment terms text (BT-20): the given one, else generated from the payment kind. */
export function zahlungsbedingungenText(r: Rechnung): string {
  if (ausgefuellt(r.zahlungsbedingungen)) return r.zahlungsbedingungen.trim();
  const faellig = `${r.faelligAm.slice(8, 10)}.${r.faelligAm.slice(5, 7)}.${r.faelligAm.slice(0, 4)}`;
  const betrag = centDeutsch(summenBerechnen(r.positionen).zahlbetragCent);
  if (r.zahlung.art === 'lastschrift')
    return `Der Betrag von ${betrag} EUR wird am ${faellig} per SEPA-Lastschrift (Mandat ${r.zahlung.mandatsreferenz.trim()}) eingezogen.`;
  return `Zahlbar bis ${faellig} ohne Abzug.`;
}

function aufschluesselungKnoten(z: Steueraufschluesselung): Knoten {
  return el('ram:ApplicableTradeTax', [
    el('ram:CalculatedAmount', centText(z.steuerCent)),
    el('ram:TypeCode', 'VAT'),
    z.befreiungsgrund ? el('ram:ExemptionReason', z.befreiungsgrund.trim()) : false,
    el('ram:BasisAmount', centText(z.grundCent)),
    el('ram:CategoryCode', z.kategorie),
    z.befreiungscode ? el('ram:ExemptionReasonCode', z.befreiungscode.trim()) : false,
    el('ram:RateApplicablePercent', satzText(z.satzHundertstel)),
  ]);
}

/**
 * The invoice as CII XML (text). Throws `RechnungFehler` when the input is incomplete —
 * check first with `rechnungPruefen` to show the problems in the form.
 */
export function ciiXmlErzeugen(r: Rechnung): string {
  const fehler = rechnungPruefen(r);
  if (fehler.length > 0) throw new RechnungFehler(fehler);
  const s = summenBerechnen(r.positionen);
  const v = r.verkaeufer;
  const k = r.kaeufer;
  const waehrung = r.waehrung;

  const positionen = r.positionen.map((p, i) =>
    el('ram:IncludedSupplyChainTradeLineItem', [
      el('ram:AssociatedDocumentLineDocument', [el('ram:LineID', String(i + 1))]),
      el('ram:SpecifiedTradeProduct', [el('ram:Name', p.bezeichnung.trim())]),
      el('ram:SpecifiedLineTradeAgreement', [
        el('ram:NetPriceProductTradePrice', [el('ram:ChargeAmount', centText(p.einzelpreisCent))]),
      ]),
      el('ram:SpecifiedLineTradeDelivery', [
        el('ram:BilledQuantity', mengeText(p.mengeTausendstel), ['unitCode', p.einheit]),
      ]),
      el('ram:SpecifiedLineTradeSettlement', [
        el('ram:ApplicableTradeTax', [
          el('ram:TypeCode', 'VAT'),
          el('ram:CategoryCode', p.steuerkategorie),
          el(
            'ram:RateApplicablePercent',
            satzText(p.steuerkategorie === 'S' ? p.steuersatzHundertstel : 0),
          ),
        ]),
        el('ram:SpecifiedTradeSettlementLineMonetarySummation', [
          el('ram:LineTotalAmount', centText(s.positionenCent[i] ?? 0)),
        ]),
      ]),
    ]),
  );

  // BR-CO-26: the seller must be identifiable by BT-29, BT-30 or BT-31
  const verkaeuferKennung =
    !ausgefuellt(v.ustIdNr) && !ausgefuellt(v.registernummer) && ausgefuellt(v.steuernummer)
      ? v.steuernummer.trim()
      : undefined;
  const kontakt =
    ausgefuellt(v.ansprechpartner) || ausgefuellt(v.telefon) || ausgefuellt(v.email)
      ? el('ram:DefinedTradeContact', [
          ausgefuellt(v.ansprechpartner) && el('ram:PersonName', v.ansprechpartner.trim()),
          ausgefuellt(v.telefon) &&
            el('ram:TelephoneUniversalCommunication', [el('ram:CompleteNumber', v.telefon.trim())]),
          ausgefuellt(v.email) &&
            el('ram:EmailURIUniversalCommunication', [el('ram:URIID', v.email.trim())]),
        ])
      : false;

  const vertrag = el('ram:ApplicableHeaderTradeAgreement', [
    ausgefuellt(k.kaeuferReferenz) && el('ram:BuyerReference', k.kaeuferReferenz.trim()),
    el('ram:SellerTradeParty', [
      verkaeuferKennung !== undefined && el('ram:ID', verkaeuferKennung),
      el('ram:Name', v.name.trim()),
      ausgefuellt(v.registernummer) &&
        el('ram:SpecifiedLegalOrganization', [el('ram:ID', v.registernummer.trim())]),
      kontakt,
      adresse(v.anschrift),
      ausgefuellt(v.email) &&
        el('ram:URIUniversalCommunication', [el('ram:URIID', v.email.trim(), ['schemeID', 'EM'])]),
      ausgefuellt(v.ustIdNr) &&
        el('ram:SpecifiedTaxRegistration', [
          el('ram:ID', kennungNormal(v.ustIdNr), ['schemeID', 'VA']),
        ]),
      ausgefuellt(v.steuernummer) &&
        el('ram:SpecifiedTaxRegistration', [
          el('ram:ID', v.steuernummer.trim(), ['schemeID', 'FC']),
        ]),
    ]),
    el('ram:BuyerTradeParty', [
      el('ram:Name', k.name.trim()),
      adresse(k.anschrift),
      ausgefuellt(k.email) &&
        el('ram:URIUniversalCommunication', [el('ram:URIID', k.email.trim(), ['schemeID', 'EM'])]),
      ausgefuellt(k.ustIdNr) &&
        el('ram:SpecifiedTaxRegistration', [
          el('ram:ID', kennungNormal(k.ustIdNr), ['schemeID', 'VA']),
        ]),
    ]),
  ]);

  const lieferung = el('ram:ApplicableHeaderTradeDelivery', [
    r.leistung.art === 'tag' &&
      el('ram:ActualDeliverySupplyChainEvent', [
        el('ram:OccurrenceDateTime', [datum102(r.leistung.datum)]),
      ]),
  ]);

  const zahlung = r.zahlung;
  const zahlungsmittel =
    zahlung.art === 'ueberweisung'
      ? el('ram:SpecifiedTradeSettlementPaymentMeans', [
          el('ram:TypeCode', '58'),
          el('ram:PayeePartyCreditorFinancialAccount', [
            el('ram:IBANID', ibanNormal(zahlung.konto.iban)),
          ]),
          ausgefuellt(zahlung.konto.bic) &&
            el('ram:PayeeSpecifiedCreditorFinancialInstitution', [
              el('ram:BICID', zahlung.konto.bic.replace(/\s+/g, '').toUpperCase()),
            ]),
        ])
      : el('ram:SpecifiedTradeSettlementPaymentMeans', [
          el('ram:TypeCode', '59'),
          el('ram:PayerPartyDebtorFinancialAccount', [
            el('ram:IBANID', ibanNormal(zahlung.kaeuferIban)),
          ]),
        ]);

  const summation = el('ram:SpecifiedTradeSettlementHeaderMonetarySummation', [
    el('ram:LineTotalAmount', centText(s.nettoCent)),
    el('ram:TaxBasisTotalAmount', centText(s.nettoCent)),
    el('ram:TaxTotalAmount', centText(s.steuerCent), ['currencyID', waehrung]),
    el('ram:GrandTotalAmount', centText(s.bruttoCent)),
    el('ram:DuePayableAmount', centText(s.zahlbetragCent)),
  ]);
  const abrechnungFertig = el('ram:ApplicableHeaderTradeSettlement', [
    zahlung.art === 'lastschrift' &&
      el('ram:CreditorReferenceID', kennungNormal(zahlung.glaeubigerId)),
    zahlung.art === 'ueberweisung' && el('ram:PaymentReference', r.nummer.trim()),
    el('ram:InvoiceCurrencyCode', waehrung),
    zahlungsmittel,
    ...s.aufschluesselung.map(aufschluesselungKnoten),
    r.leistung.art === 'zeitraum' &&
      el('ram:BillingSpecifiedPeriod', [
        el('ram:StartDateTime', [datum102(r.leistung.von)]),
        el('ram:EndDateTime', [datum102(r.leistung.bis)]),
      ]),
    el('ram:SpecifiedTradePaymentTerms', [
      el('ram:Description', zahlungsbedingungenText(r)),
      el('ram:DueDateDateTime', [datum102(r.faelligAm)]),
      zahlung.art === 'lastschrift' &&
        el('ram:DirectDebitMandateID', zahlung.mandatsreferenz.trim()),
    ]),
    summation,
  ]);

  const wurzel = el(
    'rsm:CrossIndustryInvoice',
    [
      el('rsm:ExchangedDocumentContext', [
        el('ram:GuidelineSpecifiedDocumentContextParameter', [el('ram:ID', PROFIL_KENNUNG)]),
      ]),
      el('rsm:ExchangedDocument', [
        el('ram:ID', r.nummer.trim()),
        el('ram:TypeCode', '380'),
        el('ram:IssueDateTime', [datum102(r.datum)]),
        ausgefuellt(r.hinweis) && el('ram:IncludedNote', [el('ram:Content', r.hinweis.trim())]),
      ]),
      el('rsm:SupplyChainTradeTransaction', [...positionen, vertrag, lieferung, abrechnungFertig]),
    ],
    ['xmlns:rsm', 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100'],
    [
      'xmlns:ram',
      'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    ],
    ['xmlns:qdt', 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100'],
    ['xmlns:udt', 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100'],
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n${ausgeben(wurzel, 0)}\n`;
}
