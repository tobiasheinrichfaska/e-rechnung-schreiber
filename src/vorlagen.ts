// What the invoice form can be pre-filled with. The data comes from the caller (an app reads it from
// its own stock); this package knows nothing about where it was stored.

/** The seller's data (the club). */
export interface Vereinsdaten {
  readonly name: string;
  readonly strasse: string;
  readonly plz: string;
  readonly ort: string;
  readonly email: string;
  readonly iban: string;
  readonly bic: string;
  readonly glaeubigerId: string;
}

/** The buyer's data (a person); empty strings where nothing is known. */
export interface Kaeufervorschlag {
  readonly personId: string;
  readonly name: string;
  readonly strasse: string;
  readonly plz: string;
  readonly ort: string;
  readonly land: string;
  readonly email: string;
  readonly iban: string;
  readonly bic: string;
  readonly mandatsreferenz: string;
}
