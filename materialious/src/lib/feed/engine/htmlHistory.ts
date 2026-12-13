// Streaming reader for the HTML flavour of YouTube's Takeout history files
// (`cronologia visualizzazioni.html`, `watch-history.html`, search history).
// The file is cut into one block per `outer-cell` as the text arrives, each
// block is parsed on its own, and nothing else is kept: no DOM, no regex over
// the whole document.
import type { HistoryEntry, SearchEntry, SkipReason } from './takeout';
import { fold } from './topics';

const WATCH_URL = /[?&]v=([\w-]{11})(?:[&#]|$)/;
const CHANNEL_URL = /\/channel\/(UC[\w-]{22})/;

/* ------------------------------------------------------------- entities */

const NAMED: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	emsp: ' ',
	ensp: ' ',
	thinsp: ' '
};

export function decodeEntities(s: string): string {
	if (!s.includes('&')) return s;
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
		if (e[0] === '#') {
			const code =
				e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
		}
		return NAMED[e.toLowerCase()] ?? m;
	});
}

/** A copy that does not keep the (large) parent string alive. */
function own(s: string): string {
	return s.length < 13 ? s : s.split('').join('');
}

/* ---------------------------------------------------------------- verbs */

const WATCH_VERBS = [
	'hai guardato',
	'watched',
	'has visto',
	'has mirado',
	'vous avez regarde',
	'angesehen',
	'ha guardato',
	'viewed',
	'visto'
];
const SEARCH_VERBS = [
	'hai cercato',
	'searched for',
	'has buscado',
	'vous avez recherche',
	'gesucht'
];

/** What the leading text of an entry says it is, in IT/EN/ES/FR/DE. */
export function leadVerb(text: string): 'watch' | 'search' | null {
	const t = fold(text).trim();
	for (const v of SEARCH_VERBS) if (t.startsWith(v) || t.endsWith(v)) return 'search';
	for (const v of WATCH_VERBS) if (t.startsWith(v) || t.endsWith(v)) return 'watch';
	return null;
}

/** Removes a known verb in front of (or, in German, after) a title. */
export function stripVerb(title: string): string {
	const f = fold(title);
	for (const v of WATCH_VERBS) {
		if (f.startsWith(v + ' ')) return title.slice(v.length + 1).trim();
		if (f.endsWith(' ' + v)) return title.slice(0, title.length - v.length - 1).trim();
	}
	return title;
}

/* ---------------------------------------------------------------- dates */

const MONTHS: Record<string, number> = {
	jan: 1,
	gen: 1,
	ene: 1,
	feb: 2,
	fev: 2,
	mar: 3,
	apr: 4,
	avr: 4,
	abr: 4,
	may: 5,
	mag: 5,
	mai: 5,
	jun: 6,
	giu: 6,
	juin: 6,
	jul: 7,
	lug: 7,
	juil: 7,
	aug: 8,
	ago: 8,
	aou: 8,
	sep: 9,
	set: 9,
	oct: 10,
	ott: 10,
	okt: 10,
	nov: 11,
	dec: 12,
	dic: 12,
	dez: 12
};

/** Offsets in minutes. Unknown abbreviations are read as UTC. */
const ZONES: Record<string, number> = {
	utc: 0,
	gmt: 0,
	z: 0,
	wet: 0,
	west: 60,
	bst: 60,
	cet: 60,
	cest: 120,
	mez: 60,
	mesz: 120,
	eet: 120,
	eest: 180,
	msk: 180,
	ist: 330,
	jst: 540,
	kst: 540,
	aest: 600,
	aedt: 660,
	est: -300,
	edt: -240,
	cst: -360,
	cdt: -300,
	mst: -420,
	mdt: -360,
	pst: -480,
	pdt: -420,
	akst: -540,
	akdt: -480,
	hst: -600
};

function monthOf(word: string): number | null {
	if (word.length < 3) return null;
	return MONTHS[word] ?? MONTHS[word.slice(0, 4)] ?? MONTHS[word.slice(0, 3)] ?? null;
}

/**
 * "13 dic 2026, 20:16:28 CET", "Dec 13, 2026, 8:16:28 PM PST", "13. Dez. 2026,
 * 20:16:28 MEZ", "13 de diciembre de 2026, 20:16:28 UTC+1". ms since epoch,
 * or null when the text is no date.
 */
export function parseTakeoutDate(text: string): number | null {
	const s = fold(decodeEntities(text)).replace(/[\u202f\u00a0]/g, ' ');
	const t = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/.exec(s);
	if (!t) return null;
	const before = s.slice(0, t.index);
	const after = s.slice(t.index + t[0].length);
	const year = /\b(\d{4})\b/.exec(before);
	if (!year) return null;
	let month: number | null = null;
	for (const w of before.match(/[a-z]+/g) ?? []) {
		month = monthOf(w);
		if (month) break;
	}
	const day = /\b(\d{1,2})\b/.exec(before.replace(year[0], ' '));
	if (!month || !day) return null;
	let hour = parseInt(t[1], 10);
	if (t[4] === 'pm' && hour < 12) hour += 12;
	if (t[4] === 'am' && hour === 12) hour = 0;
	let offset = 0;
	const z = /^\s*([a-z]{1,5})?\s*(?:([+-])(\d{1,2})(?::?(\d{2}))?)?/.exec(after);
	if (z) {
		if (z[1] && ZONES[z[1]] !== undefined) offset = ZONES[z[1]];
		if (z[2]) {
			const mins = parseInt(z[3], 10) * 60 + (z[4] ? parseInt(z[4], 10) : 0);
			offset = (z[2] === '-' ? -1 : 1) * mins;
		}
	}
	const ms = Date.UTC(
		parseInt(year[1], 10),
		month - 1,
		parseInt(day[1], 10),
		hour,
		parseInt(t[2], 10),
		t[3] ? parseInt(t[3], 10) : 0
	);
	return Number.isNaN(ms) ? null : ms - offset * 60_000;
}

/* --------------------------------------------------------- block splitter */

const MARKER = 'class="outer-cell';

/** Cuts incoming text into one string per `outer-cell` block. */
export class BlockSplitter {
	private buf = '';
	private started = false;

	push(text: string): string[] {
		this.buf += text;
		const out: string[] = [];
		let from = 0;
		if (!this.started) {
			const first = this.buf.indexOf(MARKER);
			if (first < 0) {
				this.buf = this.buf.slice(-MARKER.length);
				return out;
			}
			this.started = true;
			from = first;
		}
		for (;;) {
			const next = this.buf.indexOf(MARKER, from + 1);
			if (next < 0) break;
			out.push(this.buf.slice(from, next));
			from = next;
		}
		this.buf = this.buf.slice(from);
		return out;
	}

	end(): string[] {
		const rest = this.started && this.buf ? [this.buf] : [];
		this.buf = '';
		return rest;
	}
}

/* ------------------------------------------------------------ block parser */

export type BlockResult =
	| { kind: 'watch'; entry: HistoryEntry }
	| { kind: 'search'; entry: SearchEntry }
	| { kind: 'skip'; reason: SkipReason };

function boldLabels(block: string, from: number): number {
	let n = 0;
	for (let i = block.indexOf('<b>', from); i >= 0; i = block.indexOf('<b>', i + 3)) n++;
	return n;
}

export function parseBlock(block: string): BlockResult {
	const header = /mdl-typography--title">([^<]*)</.exec(block)?.[1] ?? '';
	if (/music/i.test(header)) return { kind: 'skip', reason: 'music' };
	const at0 = block.indexOf('body-1">');
	if (at0 < 0) return { kind: 'skip', reason: 'invalid' };
	const start = at0 + 8;
	const end = block.indexOf('</div>', start);
	const cell = block.slice(start, end < 0 ? block.length : end);
	// A caption with a details line (a third bold label after "Products" and
	// before "Why am I seeing this") is an ad impression, in any locale: the
	// text is "From Google Ads", "Da Programmi pubblicitari Google", ...
	if (end >= 0 && (block.indexOf('Google Ads', end) >= 0 || boldLabels(block, end) >= 3)) {
		return { kind: 'skip', reason: 'ad' };
	}

	const links = [...cell.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)];
	if (links.length === 0) {
		return { kind: 'skip', reason: leadVerb(cell) === 'watch' ? 'removed' : 'other' };
	}
	let at: number | null = null;
	const parts = cell.split('<br>');
	for (let i = parts.length - 1; i >= 0 && at === null; i--) at = parseTakeoutDate(parts[i]);
	if (at === null) return { kind: 'skip', reason: 'invalid' };

	const href = decodeEntities(links[0][1]);
	const text = decodeEntities(links[0][2]).trim();
	if (href.includes('search_query=')) {
		return text === ''
			? { kind: 'skip', reason: 'invalid' }
			: { kind: 'search', entry: { query: own(text), at } };
	}
	if (href.includes('/post/')) return { kind: 'skip', reason: 'post' };
	if (href.includes('/shorts/')) return { kind: 'skip', reason: 'shorts' };
	const videoId = WATCH_URL.exec(href)?.[1];
	if (!videoId) return { kind: 'skip', reason: 'other' };
	const channel = links.find((l) => CHANNEL_URL.test(l[1]));
	if (!channel) return { kind: 'skip', reason: 'removed' };
	if (text === '' || /^https?:\/\//.test(text)) return { kind: 'skip', reason: 'removed' };
	return {
		kind: 'watch',
		entry: {
			videoId,
			title: own(text),
			channelId: CHANNEL_URL.exec(channel[1])![1],
			channelName: own(decodeEntities(channel[2]).trim()),
			at
		}
	};
}

/* ------------------------------------------------------------- the drivers */

export interface HtmlParse {
	watch: HistoryEntry[];
	searches: SearchEntry[];
	skipped: Partial<Record<SkipReason, number>>;
}

/** Feed text in any chunking; `end()` returns everything parsed. */
export class HtmlHistoryParser {
	private splitter = new BlockSplitter();
	private out: HtmlParse = { watch: [], searches: [], skipped: {} };

	private take(blocks: string[]) {
		for (const b of blocks) {
			const r = parseBlock(b);
			if (r.kind === 'watch') this.out.watch.push(r.entry);
			else if (r.kind === 'search') this.out.searches.push(r.entry);
			else this.out.skipped[r.reason] = (this.out.skipped[r.reason] ?? 0) + 1;
		}
	}
	push(text: string) {
		this.take(this.splitter.push(text));
	}
	end(): HtmlParse {
		this.take(this.splitter.end());
		return this.out;
	}
}

const SLICE = 1 << 20;

/** Whole text in memory (tests, small files). */
export function parseHistoryHtml(text: string): HtmlParse {
	const p = new HtmlHistoryParser();
	for (let i = 0; i < text.length; i += SLICE) p.push(text.slice(i, i + SLICE));
	return p.end();
}
