// Turns timed text segments into words the way YouTube shows them. Automatic
// segments carry their own leading space (` is`), punctuation arrives as
// separate segments (`,` `.`) and apostrophes split words (`don` `'t`), so the
// words are joined by the spaces the source states, never by a blind
// separator. `>>` (a speaker change) starts a new line and is kept; a segment
// of punctuation alone is glued to the word before it or dropped.
// Pure, so it is unit tested with `node --test`. The native app does the same
// (CaptionText.kt) and docs/CAPTIONS.md describes both.

/** One spoken word (or one caption cue for an uploaded track) in seconds. */
export interface TimedWord {
	start: number;
	text: string;
	/** The word starts a new line: a source line break or a speaker change. */
	br?: boolean;
}

const CLOSING = ',.!?:;…%)]}»”’\'';
const OPENING = '([{«“¿¡';
const APOSTROPHES = "'’";
const SPEAKER = /^(&gt;|>){2}/;
/** A punctuation-only segment closes the word before it only when it follows within this many seconds. */
const GLUE_SECONDS = 2;

export const isPunctuationOnly = (text: string): boolean => !/[\p{L}\p{N}]/u.test(text);

/** Carries a pending line break from one segment (or cue) to the next. */
export interface WordBuilder {
	words: TimedWord[];
	pendingBreak: boolean;
}

export const newBuilder = (): WordBuilder => ({ words: [], pendingBreak: false });

/** Adds the words of one segment whose raw text keeps its spaces. */
export function addSegment(builder: WordBuilder, raw: string, start: number): void {
	const parts = raw.split('\n');
	for (const [index, part] of parts.entries()) {
		if (index > 0) builder.pendingBreak = true;
		const clean = part.replace(/\s+/g, ' ');
		const text = clean.trim();
		if (!text) continue;
		const leadingSpace = clean.startsWith(' ');
		const prev = builder.words.at(-1);
		const speaker = SPEAKER.test(text);
		// Punctuation alone never starts a word: it closes the one before it, or is dropped.
		const marks = isPunctuationOnly(text) && !speaker;
		const glue =
			prev &&
			!builder.pendingBreak &&
			!speaker &&
			(marks
				? CLOSING.includes(text[0]) && start - prev.start <= GLUE_SECONDS
				: !leadingSpace &&
					(CLOSING.includes(text[0]) ||
						OPENING.includes(prev.text.at(-1)!) ||
						APOSTROPHES.includes(prev.text.at(-1)!)));
		if (glue) {
			prev.text += text;
		} else if (marks) {
			// A lone mark with nothing to close, or long after the words: nothing to show.
		} else {
			const word: TimedWord = { start, text: speaker ? text.replace('&gt;', '>') : text };
			if (builder.pendingBreak || speaker) word.br = true;
			builder.words.push(word);
			builder.pendingBreak = false;
		}
	}
}

/** Adds a cue without word timings: its words are spread over its duration by length. */
export function addCue(builder: WordBuilder, text: string, start: number, end: number): void {
	const lines = text.split('\n');
	const flat = lines.flatMap((line, lineIndex) =>
		line
			.trim()
			.split(/\s+/)
			.filter(Boolean)
			.map((word, wordIndex) => ({ word, br: lineIndex > 0 && wordIndex === 0 }))
	);
	if (flat.length === 0) {
		if (text.includes('\n')) builder.pendingBreak = true;
		return;
	}
	if (flat.every(({ word }) => isPunctuationOnly(word) && !SPEAKER.test(word))) {
		const prev = builder.words.at(-1);
		const marks = flat.map(({ word }) => word).join('');
		if (prev && CLOSING.includes(marks[0]) && start - prev.start <= GLUE_SECONDS) prev.text += marks;
		return;
	}
	const duration = Math.max(end - start, 0.001);
	const total = flat.reduce((sum, { word }) => sum + word.length + 1, 0);
	let used = 0;
	let first = true;
	for (const { word, br } of flat) {
		const at = start + (duration * used) / total;
		used += word.length + 1;
		const speaker = SPEAKER.test(word);
		const prev = builder.words.at(-1);
		if (isPunctuationOnly(word) && !speaker) {
			if (prev && CLOSING.includes(word[0])) prev.text += word;
		} else {
			const entry: TimedWord = { start: at, text: speaker ? word.replace('&gt;', '>') : word };
			if (br || speaker || (first && builder.pendingBreak)) entry.br = true;
			builder.words.push(entry);
		}
		first = false;
	}
	builder.pendingBreak = false;
}

/** Strips the tags of a WebVTT cue text (`<c>`, `<00:01.000>`, `<v Name>`) and decodes its entities. */
export function plainCueText(text: string): string {
	return text
		.replace(/<[^>]*>/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&quot;/g, '"');
}

/** The words of whole caption cues (a machine translation has no word timings), spread over each cue. */
export function wordsFromCues(
	cues: readonly { startTime: number; endTime: number; text: string }[]
): TimedWord[] {
	const builder = newBuilder();
	for (const cue of [...cues].sort((a, b) => a.startTime - b.startTime)) {
		addCue(builder, plainCueText(cue.text), cue.startTime, Math.max(cue.endTime, cue.startTime + 0.001));
	}
	return builder.words;
}
