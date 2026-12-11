// Rolling captions for automatic tracks, as on youtube.com: words appear as they
// are spoken, two lines at most, the older line moves up when a new one starts.
// Pure so it is unit tested with `node --test`.

import type { TimedWord } from './timedText';

export interface RollLine {
	start: number;
	/** When the last word was spoken. */
	last: number;
	words: TimedWord[];
}

export interface RollOptions {
	/** Characters that fit a line. */
	maxChars: number;
	/** Silence (seconds) after which speech starts a fresh pair of lines. */
	pause?: number;
}

export const ROLL_PAUSE = 2.5;
/** How long a line stays after its last word. */
export const ROLL_HOLD = 1.6;

/** Breaks timed words into lines of at most `maxChars` (a longer word gets its own); a word flagged `br` starts a line. */
export function buildLines(words: readonly TimedWord[], options: RollOptions): RollLine[] {
	const lines: RollLine[] = [];
	let current: RollLine | undefined;
	let length = 0;
	for (const word of words) {
		const added = length + (current ? 1 : 0) + word.text.length;
		if (!current || word.br || added > options.maxChars) {
			current = { start: word.start, last: word.start, words: [] };
			lines.push(current);
			length = 0;
		}
		length += (current.words.length ? 1 : 0) + word.text.length;
		current.words.push(word);
		current.last = word.start;
	}
	return lines;
}

export interface RollRow {
	/** Index of the line: a stable key, so a kept line is not redrawn when it moves up. */
	key: number;
	text: string;
}

const textOf = (words: readonly TimedWord[]) => words.map((word) => word.text).join(' ');

/** The rows to show at `time`: none, one, or the previous and the current line. */
export function rollAt(
	lines: readonly RollLine[],
	time: number,
	pause: number = ROLL_PAUSE
): RollRow[] {
	// Last line whose first word has been spoken.
	let low = 0;
	let high = lines.length - 1;
	let index = -1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		if (lines[middle].start <= time) {
			index = middle;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}
	if (index < 0) return [];

	const line = lines[index];
	if (time > line.last + ROLL_HOLD) return [];

	const rows: RollRow[] = [];
	const previous = lines[index - 1];
	if (previous && line.start - previous.last <= pause) {
		rows.push({ key: index - 1, text: textOf(previous.words) });
	}
	rows.push({
		key: index,
		text: textOf(line.words.filter((word) => word.start <= time))
	});
	return rows;
}

export function sameRows(a: readonly RollRow[], b: readonly RollRow[]): boolean {
	return (
		a.length === b.length && a.every((row, i) => row.key === b[i].key && row.text === b[i].text)
	);
}

/** Characters per line for a caption box, from its width and the font size in px. */
export function charsPerLine(boxWidth: number, fontPx: number): number {
	if (!(boxWidth > 0) || !(fontPx > 0)) return 32;
	return Math.max(16, Math.min(42, Math.floor((boxWidth * 0.8) / (fontPx * 0.55))));
}
