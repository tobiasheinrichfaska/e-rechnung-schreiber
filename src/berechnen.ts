// Totals of an invoice: per position, per VAT breakdown line, net, VAT, gross, amount due.
// Rounding: every position total to whole cent (half up); VAT per breakdown line (category and rate)
// once from the sum of its bases, not per position — the rule EN 16931 (BR-CO-17) and the checker apply.
import { positionssummeCent, steuerCent } from './betrag.ts';
import type { Position, Steueraufschluesselung, Summen } from './typen.ts';

export function summenBerechnen(positionen: readonly Position[]): Summen {
  const positionenCent = positionen.map((p) =>
    positionssummeCent(p.mengeTausendstel, p.einzelpreisCent),
  );
  const gruppen = new Map<string, { p: Position; grund: number }>();
  positionen.forEach((p, i) => {
    const satz = p.steuerkategorie === 'S' ? p.steuersatzHundertstel : 0;
    const schluessel = `${p.steuerkategorie}|${satz}`;
    const zeile = gruppen.get(schluessel);
    const betrag = positionenCent[i] ?? 0;
    if (zeile) zeile.grund += betrag;
    else gruppen.set(schluessel, { p, grund: betrag });
  });
  const aufschluesselung: Steueraufschluesselung[] = [...gruppen.values()]
    .map(({ p, grund }) => {
      const satz = p.steuerkategorie === 'S' ? p.steuersatzHundertstel : 0;
      const mitGrund = p.steuerkategorie === 'E' || p.steuerkategorie === 'AE';
      return {
        kategorie: p.steuerkategorie,
        satzHundertstel: satz,
        grundCent: grund,
        steuerCent: steuerCent(grund, satz),
        // only E and AE carry a reason in the breakdown (BR-S-10 forbids one on S)
        ...(mitGrund && p.befreiungsgrund ? { befreiungsgrund: p.befreiungsgrund } : {}),
        ...(mitGrund && p.befreiungscode ? { befreiungscode: p.befreiungscode } : {}),
      };
    })
    .sort((a, b) =>
      a.kategorie === b.kategorie
        ? b.satzHundertstel - a.satzHundertstel
        : a.kategorie.localeCompare(b.kategorie),
    );
  const nettoCent = positionenCent.reduce((s, c) => s + c, 0);
  const steuer = aufschluesselung.reduce((s, z) => s + z.steuerCent, 0);
  const brutto = nettoCent + steuer;
  return {
    positionenCent,
    nettoCent,
    aufschluesselung,
    steuerCent: steuer,
    bruttoCent: brutto,
    zahlbetragCent: brutto,
  };
}
