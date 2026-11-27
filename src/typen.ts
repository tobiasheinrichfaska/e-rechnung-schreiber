// Data model of the e-invoice writer (profile EN 16931 „COMFORT“ of ZUGFeRD / Factur-X).
// Amounts in cent, quantity in thousandths, tax rate in hundredths of a percent — no floats.

/** A day as `JJJJ-MM-TT`. */
export type Tag = string;

/** VAT category (UNTDID 5305): S standard rate, Z zero rate, E exempt, AE reverse charge. */
export type Steuerkategorie = 'S' | 'Z' | 'E' | 'AE';

export interface Anschrift {
  readonly strasse: string;
  readonly plz: string;
  readonly ort: string;
  /** ISO 3166 alpha-2, e.g. `DE`. */
  readonly land: string;
}

export interface Verkaeufer {
  readonly name: string;
  readonly anschrift: Anschrift;
  /** VAT identification number (BT-31), e.g. `DE123456789`. */
  readonly ustIdNr?: string;
  /** National tax number (BT-32), e.g. `12/345/67890`. */
  readonly steuernummer?: string;
  /** Register number (BT-30), e.g. `VR 1234`. */
  readonly registernummer?: string;
  readonly email?: string;
  readonly telefon?: string;
  readonly ansprechpartner?: string;
}

export interface Kaeufer {
  readonly name: string;
  readonly anschrift: Anschrift;
  readonly ustIdNr?: string;
  /** Buyer reference / Leitweg-ID (BT-10), optional. */
  readonly kaeuferReferenz?: string;
  readonly email?: string;
}

export interface Bankverbindung {
  readonly iban: string;
  readonly bic?: string;
}

export type Zahlungsart =
  | { readonly art: 'ueberweisung'; readonly konto: Bankverbindung }
  | {
      readonly art: 'lastschrift';
      /** SEPA creditor identifier (BT-90). */
      readonly glaeubigerId: string;
      /** Mandate reference (BT-89). */
      readonly mandatsreferenz: string;
      /** Account of the buyer that is debited (BT-91). */
      readonly kaeuferIban: string;
    };

export interface Position {
  readonly bezeichnung: string;
  /** Quantity in thousandths (1,5 = 1500). */
  readonly mengeTausendstel: number;
  /** UN/ECE Recommendation 20 code, e.g. `C62` piece, `HUR` hour, `DAY`, `MON`, `ANN`. */
  readonly einheit: string;
  /** Net unit price in cent. */
  readonly einzelpreisCent: number;
  readonly steuerkategorie: Steuerkategorie;
  /** Rate in hundredths of a percent (1900 = 19 %); 0 for Z, E and AE. */
  readonly steuersatzHundertstel: number;
  /** Reason for E and AE (BT-120), e.g. `Kleinunternehmer gemäß § 19 UStG`. */
  readonly befreiungsgrund?: string;
  /** Reason code (BT-121), e.g. `vatex-eu-132` — optional. */
  readonly befreiungscode?: string;
}

export type Leistung =
  | { readonly art: 'tag'; readonly datum: Tag }
  | { readonly art: 'zeitraum'; readonly von: Tag; readonly bis: Tag };

export interface Rechnung {
  /** Invoice number (BT-1). */
  readonly nummer: string;
  /** Issue date (BT-2). */
  readonly datum: Tag;
  /** Date or period of the supply (BT-72, BT-73/74); § 14 Abs. 4 Nr. 6 UStG. */
  readonly leistung: Leistung;
  /** Due date (BT-9). */
  readonly faelligAm: Tag;
  /** Only EUR is supported. */
  readonly waehrung: 'EUR';
  readonly verkaeufer: Verkaeufer;
  readonly kaeufer: Kaeufer;
  readonly positionen: readonly Position[];
  readonly zahlung: Zahlungsart;
  /** Free note on the invoice (BT-22), optional. */
  readonly hinweis?: string;
  /** Payment terms text (BT-20); generated when empty. */
  readonly zahlungsbedingungen?: string;
}

/** One line of the VAT breakdown (BG-23). */
export interface Steueraufschluesselung {
  readonly kategorie: Steuerkategorie;
  readonly satzHundertstel: number;
  readonly grundCent: number;
  readonly steuerCent: number;
  readonly befreiungsgrund?: string;
  readonly befreiungscode?: string;
}

export interface Summen {
  /** Net total per position, same order as `positionen`. */
  readonly positionenCent: readonly number[];
  /** Sum of the net totals (BT-106 = BT-109, there are no allowances or charges). */
  readonly nettoCent: number;
  readonly aufschluesselung: readonly Steueraufschluesselung[];
  /** Total VAT (BT-110). */
  readonly steuerCent: number;
  /** Total with VAT (BT-112). */
  readonly bruttoCent: number;
  /** Amount due (BT-115). */
  readonly zahlbetragCent: number;
}

/** Units offered in the form (UN/ECE Recommendation 20); the validation accepts any 2–3 character code. */
export const EINHEITEN: readonly { readonly code: string; readonly name: string }[] = [
  { code: 'C62', name: 'Stück' },
  { code: 'HUR', name: 'Stunde' },
  { code: 'DAY', name: 'Tag' },
  { code: 'WEE', name: 'Woche' },
  { code: 'MON', name: 'Monat' },
  { code: 'ANN', name: 'Jahr' },
  { code: 'LS', name: 'Pauschale' },
  { code: 'KGM', name: 'Kilogramm' },
  { code: 'LTR', name: 'Liter' },
  { code: 'MTR', name: 'Meter' },
  { code: 'KMT', name: 'Kilometer' },
  { code: 'MTK', name: 'Quadratmeter' },
  { code: 'KWH', name: 'Kilowattstunde' },
  { code: 'XPP', name: 'Stück (Packung)' },
];
