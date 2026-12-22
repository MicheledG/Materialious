import { BIGRAM_MIN_COUNT, TOPICS_PER_TITLE } from './constants';

const STOP_EN =
	'the and for are but not you your all any can had her was one our out has have him his how its let may new now old see two way who did get got she too use from with that this they them then than what when where which will would about after again also been before being both could does doing down each few into just more most much must only other over own same should some such there these those through under until very were while here official video videos full episode part channel live new best top vs going happening really today inside outside tonight yesterday tomorrow now here there still even ever never always again away back down off over under next last first just like make made making take took look looking come coming goes gone went know thing things many something anything everything'.split(
		' '
	);
const STOP_IT =
	'alla allo alle agli all nei perche perché cosi così quando dove che chi con per tra fra una uno gli dei del della delle dello degli dal dalla dalle nel nella nelle nello negli sul sulla sulle sono come anche questo questa questi queste quello quella piu più non mia mio miei sue suo suoi tuo tua loro cosa cose fare fatto ogni ancora tutto tutti tutte molto dopo prima sempre solo essere stato stati avere ecco ecco video puntata completa ufficiale nuovo nuova nuovi nuove migliori migliore sta stai stanno sto stiamo stare fuori dentro sopra sotto ora oggi ieri domani qui qua la li via gia poi mai tanto poco senza contro verso mentre dire andare vedere succedendo succede successo fatto fanno faccio puo possono posso vuole voglio devo deve ecco dove perche cosa cose hanno aveva era erano sia siamo siete avere stata stato sono'.split(
		' '
	);

// Words that say nothing about a subject on their own: the vocabulary of titles and the hashtags of Shorts. They stay
// in the profile and in pairs ("max verstappen", "world cup"), but alone they are neither a topic nor a match.
const WEAK =
	'shorts short viral fyp foryou foryoupage pov funny comedy humor humour meme memes sketch relatable moments moment trending reel reels tiktok challenge gymhumor gymcomedy gymtok why first second third time times day days week month year years every watch watching show shows world made big small great good bad better worst real true life people man men guy guys woman women girl boy friend friends home house start end old young pro max plus ultra mini one two three four five ten hour hours minute minutes story stories explained explains review reaction interview highlights highlight goals goal game games play players race team music song songs feat ita eng sub italia italian italiano italiana italiani italiane storia storie vita mondo anno anni giorno giorni volta volte persone gente uomo donna amici casa parte spiegato spiegata spiega recensione intervista partita gara squadra musica canzone gol primo prima secondo seconda ultimo ultima grande grandi bello bella brutto vero vera don doesn isn can won let'.split(
		' '
	);
const WEAK_WORDS = new Set<string>(WEAK.map((w) => fold(w)));

// The hashtags of Shorts among them: a pair that holds one ("gym viral") is two hashtags, not a subject.
const HASHTAG_FILLER = new Set<string>(
	'shorts short viral fyp foryou foryoupage pov funny humor humour meme memes relatable trending reel reels tiktok challenge gymhumor gymcomedy gymtok'.split(
		' '
	)
);

/** A pair of words that Home would not offer as a topic of its own. */
export function isFillerPair(token: string): boolean {
	const [a, b] = token.split(' ');
	if (b === undefined) return false;
	return HASHTAG_FILLER.has(a) || HASHTAG_FILLER.has(b) || a.includes(b) || b.includes(a);
}

/** A topic made only of words that say nothing about a subject. */
export function isWeakTopic(token: string): boolean {
	return token.split(' ').every((w) => WEAK_WORDS.has(w) || STOPWORDS.has(w));
}

const STOPWORDS = new Set<string>([...STOP_EN, ...STOP_IT].map(fold));

/** Lowercase, strip diacritics, keep letters and digits as words. */
export function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{M}+/gu, '')
		.toLowerCase();
}

/** All words of the text, folded, in order, stopwords included. */
export function words(text: string): string[] {
	return fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function keepWord(w: string): boolean {
	if (w.length < 3) return false;
	if (/^\p{N}+$/u.test(w)) return false;
	return !STOPWORDS.has(w);
}

/**
 * Unigrams in order of first appearance, then the bigrams of adjacent kept
 * words that are present in `bigrams`. At most TOPICS_PER_TITLE entries, no
 * duplicates.
 */
export function tokenize(text: string, bigrams?: ReadonlySet<string>): string[] {
	const kept: (string | null)[] = words(text).map((w) => (keepWord(w) ? w : null));
	const out: string[] = [];
	const seen = new Set<string>();
	const add = (t: string) => {
		if (!seen.has(t)) {
			seen.add(t);
			out.push(t);
		}
	};
	for (const w of kept) if (w) add(w);
	if (bigrams && bigrams.size > 0) {
		for (let i = 0; i + 1 < kept.length; i++) {
			const a = kept[i];
			const b = kept[i + 1];
			if (a && b && bigrams.has(`${a} ${b}`)) add(`${a} ${b}`);
		}
	}
	return out.slice(0, TOPICS_PER_TITLE);
}

/** Adjacent kept-word pairs of one title, unique per title. */
export function bigramsOf(text: string): string[] {
	const kept = words(text).map((w) => (keepWord(w) ? w : null));
	const out = new Set<string>();
	for (let i = 0; i + 1 < kept.length; i++) {
		const a = kept[i];
		const b = kept[i + 1];
		if (a && b) out.add(`${a} ${b}`);
	}
	return [...out];
}

/** Bigrams seen in at least BIGRAM_MIN_COUNT of the given titles. */
export function frequentBigrams(titles: readonly string[]): Set<string> {
	const counts = new Map<string, number>();
	for (const title of titles) {
		for (const b of bigramsOf(title)) counts.set(b, (counts.get(b) ?? 0) + 1);
	}
	const out = new Set<string>();
	for (const [b, n] of counts) if (n >= BIGRAM_MIN_COUNT) out.add(b);
	return out;
}

/** Normalised form of a user typed follow/block phrase. */
export function normalizePhrase(text: string): string {
	return words(text).join(' ');
}

/** Does the folded text contain the phrase as whole words? */
export function containsPhrase(textWords: string, phrase: string): boolean {
	if (phrase === '') return false;
	return ` ${textWords} `.includes(` ${phrase} `);
}

/** idf over a candidate batch: ln(1 + M/(1+df)) / ln(1 + M), M = batch size. */
export function idfTable(batch: readonly (readonly string[])[]): (token: string) => number {
	const df = new Map<string, number>();
	for (const tokens of batch) for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1);
	const m = batch.length;
	const norm = Math.log(1 + m);
	return (token) => (m === 0 ? 0 : Math.log(1 + m / (1 + (df.get(token) ?? 0))) / norm);
}

export function jaccard(a: readonly string[], b: readonly string[]): number {
	if (a.length === 0 || b.length === 0) return 0;
	const sb = new Set(b);
	const sa = new Set(a);
	let inter = 0;
	for (const t of sa) if (sb.has(t)) inter++;
	return inter / (sa.size + sb.size - inter);
}
