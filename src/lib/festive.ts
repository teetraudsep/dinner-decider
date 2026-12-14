/**
 * Festive dinner styles (Christmas, Easter, Midsummer, New Year).
 * They work like cuisines: picked in Today's preferences and sent with the other cuisines.
 * In the days before each holiday, Today's preferences offers a one-tap hint.
 */

export type Festive = {
  /** The "cuisine" name sent to the server. */
  style: string;
  emoji: string;
  /** Shown on the hint, e.g. "Christmas dinner?" */
  hint: string;
};

export const FESTIVE_STYLES: Festive[] = [
  { style: 'Christmas', emoji: '🎄', hint: 'Christmas dinner?' },
  { style: 'New Year', emoji: '🥂', hint: 'New Year dinner?' },
  { style: 'Easter', emoji: '🐣', hint: 'Easter dinner?' },
  { style: 'Midsummer', emoji: '🔥', hint: 'Midsummer dinner?' },
];

const byStyle = (style: string) => FESTIVE_STYLES.find((f) => f.style === style)!;

/** Easter Sunday for a year (Western church, the "anonymous Gregorian" method). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = March, 4 = April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const DAY = 86_400_000;

/** Whole days from a to b, by calendar date (ignores the time of day). */
function daysBetween(a: Date, b: Date): number {
  const start = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const end = new Date(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((end.getTime() - start.getTime()) / DAY);
}

/**
 * The festive style in season on this date, or null.
 * - Christmas: 10 to 26 December (Christmas Eve, the 24th, is the big dinner).
 * - New Year: 27 December to 1 January.
 * - Easter: two weeks before Easter Sunday until Easter Monday.
 * - Midsummer (Jaanipäev): 10 to 24 June.
 */
export function festiveNow(date: Date = new Date()): Festive | null {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (month === 12 && day >= 10 && day <= 26) return byStyle('Christmas');
  if ((month === 12 && day >= 27) || (month === 1 && day === 1)) return byStyle('New Year');
  if (month === 6 && day >= 10 && day <= 24) return byStyle('Midsummer');
  const toEaster = daysBetween(date, easterSunday(date.getFullYear()));
  if (toEaster <= 14 && toEaster >= -1) return byStyle('Easter');
  return null;
}

export function isFestive(style: string): boolean {
  return FESTIVE_STYLES.some((f) => f.style === style);
}
