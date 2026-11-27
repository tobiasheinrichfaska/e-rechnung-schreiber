// Calendar days as `JJJJ-MM-TT` strings, without time zones.
import type { Tag } from './typen.ts';

/** True for a real calendar day in the form `JJJJ-MM-TT`. */
export function istTag(t: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

/** A day plus a number of days (calendar arithmetic without time zones). */
export function tagPlusTage(tag: Tag, tage: number): Tag {
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}
