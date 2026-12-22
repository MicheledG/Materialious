// The age of a video from the words a list shows ("2 days ago", "3 giorni fa", "1y ago"). Related, search and
// channel lists give no timestamp, and without an age an old upload ranks like a new one.
import { DAY_MS } from './constants';

const HOUR = DAY_MS / 24;
/** Folded unit words and abbreviations, English and Italian. */
const UNITS: Record<string, number> = {};
for (const [ms, names] of [
	[1000, 's sec secs second seconds secondo secondi'],
	[60_000, 'm min mins minute minutes minuto minuti'],
	[HOUR, 'h hr hrs hour hours ora ore'],
	[DAY_MS, 'd day days g gg giorno giorni'],
	[7 * DAY_MS, 'w wk wks week weeks sett settimana settimane'],
	[30 * DAY_MS, 'mo mos month months mese mesi'],
	[365 * DAY_MS, 'y yr yrs year years anno anni']
] as const)
	for (const name of names.split(' ')) UNITS[name] = ms;

/** Milliseconds since publication, or null when the text is not a relative age. */
export function ageOfText(text: string | undefined): number | null {
	const t = (text ?? '').toLowerCase();
	if (!/(^|[^a-z])(ago|fa)([^a-z]|$)/.test(t)) return null;
	const m = /(?:^|\s)(\d+|an?|una?|un')\s*([a-z]+)/.exec(t);
	if (!m) return null;
	const unit = UNITS[m[2]];
	if (unit === undefined) return null;
	return (/^\d/.test(m[1]) ? Number(m[1]) : 1) * unit;
}
