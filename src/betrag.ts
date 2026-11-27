// Exact decimal arithmetic for invoice amounts: integers only (BigInt inside), never floating point.
// Quantity = thousandths, price and amounts = cent, tax rate = hundredths of a percent.

/** Rounds `zaehler / nenner` half away from zero (commercial rounding). `nenner` must be > 0. */
export function rundenHalbAufwaerts(zaehler: bigint, nenner: bigint): bigint {
  if (nenner <= 0n) throw new RangeError('Nenner muss positiv sein');
  const negativ = zaehler < 0n;
  const betrag = negativ ? -zaehler : zaehler;
  const q = (betrag * 2n + nenner) / (nenner * 2n);
  return negativ ? -q : q;
}

/** Position total in cent: quantity (thousandths) × unit price (cent), rounded to whole cent. */
export function positionssummeCent(mengeTausendstel: number, einzelpreisCent: number): number {
  return Number(rundenHalbAufwaerts(BigInt(mengeTausendstel) * BigInt(einzelpreisCent), 1000n));
}

/** Tax in cent: base (cent) × rate (hundredths of a percent), rounded to whole cent. */
export function steuerCent(grundCent: number, satzHundertstel: number): number {
  return Number(rundenHalbAufwaerts(BigInt(grundCent) * BigInt(satzHundertstel), 10000n));
}

/** Cent as `1234.50` (always two decimals, dot, minus sign in front). */
export function centText(cent: number): string {
  const negativ = cent < 0;
  const abs = Math.abs(cent);
  const text = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  return negativ ? `-${text}` : text;
}

/** Cent as German text `1.234,50` (thousands dot, decimal comma). */
export function centDeutsch(cent: number): string {
  const [ganz = '0', rest = '00'] = centText(Math.abs(cent)).split('.');
  const mitPunkten = ganz.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cent < 0 ? '-' : ''}${mitPunkten},${rest}`;
}

/** Thousandths as `1.5` (no needless trailing zeros) — for the XML. */
export function mengeText(tausendstel: number): string {
  const negativ = tausendstel < 0;
  const abs = Math.abs(tausendstel);
  const rest = String(abs % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  const text = `${Math.floor(abs / 1000)}${rest ? `.${rest}` : ''}`;
  return negativ ? `-${text}` : text;
}

/** Thousandths as German text `1,5`. */
export const mengeDeutsch = (tausendstel: number) => mengeText(tausendstel).replace('.', ',');

/** Hundredths of a percent as `19` or `5.5` (XML) . */
export function satzText(hundertstel: number): string {
  const rest = String(hundertstel % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return `${Math.floor(hundertstel / 100)}${rest ? `.${rest}` : ''}`;
}

/**
 * Reads a decimal number typed by a person (`12,5`, `1.234,56`, `12.50`) into units of
 * 10^-`stellen`. Returns `undefined` when it is no number or has more decimals than allowed.
 */
export function dezimalLesen(eingabe: string, stellen: number): number | undefined {
  let t = eingabe.trim().replace(/\s/g, '');
  if (t === '') return undefined;
  // German style: dots as thousands separators when a comma is present
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const m = /^(-)?(\d+)(?:\.(\d*))?$/.exec(t);
  if (!m) return undefined;
  const nachkomma = m[3] ?? '';
  if (nachkomma.length > stellen) return undefined;
  const wert = Number(`${m[2]}${nachkomma.padEnd(stellen, '0')}`);
  if (!Number.isSafeInteger(wert)) return undefined;
  return m[1] ? -wert : wert;
}
