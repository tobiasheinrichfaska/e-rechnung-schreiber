// A tiny XML reader for the tests (well-formed, machine-written XML only: no DOCTYPE, no CDATA).
export interface Knoten {
  name: string;
  attribute: Record<string, string>;
  kinder: Knoten[];
  text: string;
}

const ENTITAETEN: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const entschluesseln = (t: string) =>
  t.replace(/&(amp|lt|gt|quot|apos);/g, (_, n: string) => ENTITAETEN[n] ?? '');

export function xmlLesen(xml: string): Knoten {
  const wurzel: Knoten = { name: '#root', attribute: {}, kinder: [], text: '' };
  const stapel: Knoten[] = [wurzel];
  const re =
    /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<\/([^>\s]+)\s*>|<([^>\s/]+)((?:\s+[^=\s]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const oben = stapel[stapel.length - 1] as Knoten;
    if (m[1] !== undefined) {
      if (oben.name !== m[1]) throw new Error(`Schluss-Tag ${m[1]} statt ${oben.name}`);
      stapel.pop();
    } else if (m[2] !== undefined) {
      const attribute: Record<string, string> = {};
      for (const a of (m[3] ?? '').matchAll(/([^=\s]+)="([^"]*)"/g))
        attribute[a[1] as string] = entschluesseln(a[2] as string);
      const k: Knoten = { name: m[2], attribute, kinder: [], text: '' };
      oben.kinder.push(k);
      if (m[4] !== '/') stapel.push(k);
    } else if (m[5] !== undefined) {
      oben.text += entschluesseln(m[5]);
    }
  }
  if (stapel.length !== 1) throw new Error('Nicht geschlossenes Element');
  const w = wurzel.kinder[0];
  if (!w || wurzel.kinder.length !== 1) throw new Error('Genau ein Wurzelelement erwartet');
  return w;
}

/** Descendants along a path of element names, e.g. `a/b/c`; every level may repeat. */
export function alle(k: Knoten, pfad: string): Knoten[] {
  return pfad
    .split('/')
    .reduce<Knoten[]>(
      (aktuell, name) => aktuell.flatMap((n) => n.kinder.filter((c) => c.name === name)),
      [k],
    );
}
export const erste = (k: Knoten, pfad: string) => alle(k, pfad)[0];
export const textVon = (k: Knoten, pfad: string) => erste(k, pfad)?.text.trim();
