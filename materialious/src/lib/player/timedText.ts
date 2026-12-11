// YouTube timed text with word timings: `fmt=json3` and `fmt=srv3`.
// Pure so it is unit tested with `node --test`. Automatic (speech recognition)
// tracks carry one segment per word, each with its offset inside its event.

import { addSegment, newBuilder, type TimedWord, type WordBuilder } from './captionText';

export type { TimedWord };

export interface TimedText {
	words: TimedWord[];
	/** True when at least one event carried per-word offsets. */
	wordTimed: boolean;
}

interface Json3Seg {
	utf8?: string;
	tOffsetMs?: number;
}
interface Json3Event {
	tStartMs?: number;
	dDurationMs?: number;
	segs?: Json3Seg[];
}

function finish(words: TimedWord[], wordTimed: boolean): TimedText {
	words.sort((a, b) => a.start - b.start);
	const unique = words.filter(
		(word, index) =>
			index === 0 || word.start !== words[index - 1].start || word.text !== words[index - 1].text
	);
	return { words: unique, wordTimed };
}

function pushSegments(
	builder: WordBuilder,
	eventStartMs: number,
	segs: { text: string; offsetMs: number | undefined }[]
): boolean {
	let timed = false;
	for (const seg of segs) {
		if (seg.offsetMs !== undefined && seg.offsetMs > 0 && seg.text.trim()) timed = true;
		addSegment(builder, seg.text, (eventStartMs + (seg.offsetMs ?? 0)) / 1000);
	}
	return timed;
}

export function parseJson3(source: string | unknown): TimedText {
	let data: unknown = source;
	if (typeof source === 'string') {
		try {
			data = JSON.parse(source);
		} catch {
			return { words: [], wordTimed: false };
		}
	}
	const events = (data as { events?: Json3Event[] } | null)?.events;
	if (!Array.isArray(events)) return { words: [], wordTimed: false };

	const builder = newBuilder();
	let wordTimed = false;
	const ordered = events
		.filter((event) => Array.isArray(event.segs) && typeof event.tStartMs === 'number')
		.sort((a, b) => a.tStartMs! - b.tStartMs!);
	for (const event of ordered) {
		const segs = event.segs!.map((seg) => ({ text: seg.utf8 ?? '', offsetMs: seg.tOffsetMs }));
		// A manual cue is one segment of whole text: it has no word timing to roll.
		if (pushSegments(builder, event.tStartMs!, segs)) wordTimed = true;
	}
	return finish(builder.words, wordTimed);
}

function decodeEntities(text: string): string {
	return text
		.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
		.replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&');
}

/** `<p t="0" d="5000"><s>hello</s><s t="400"> world</s></p>` */
export function parseSrv3(source: string): TimedText {
	const builder = newBuilder();
	let wordTimed = false;
	const paragraph = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
	for (const match of source.matchAll(paragraph)) {
		const start = /\bt="(\d+)"/.exec(match[1]);
		if (!start) continue;
		const startMs = Number(start[1]);
		const segs: { text: string; offsetMs: number | undefined }[] = [];
		const segment = /<s\b([^>]*)>([\s\S]*?)<\/s>/g;
		for (const seg of match[2].matchAll(segment)) {
			const offset = /\bt="(\d+)"/.exec(seg[1]);
			segs.push({
				text: decodeEntities(seg[2]),
				offsetMs: offset ? Number(offset[1]) : undefined
			});
		}
		if (segs.length === 0) {
			segs.push({ text: decodeEntities(match[2].replace(/<[^>]+>/g, '')), offsetMs: undefined });
		}
		if (pushSegments(builder, startMs, segs)) wordTimed = true;
	}
	return finish(builder.words, wordTimed);
}

/** `fmt=json3` URL for a YouTube timed text address; none for any other URL. */
export function json3Url(url: string): string | undefined {
	if (!/\/api\/timedtext\b/.test(url)) return undefined;
	const parsed = new URL(url);
	parsed.searchParams.set('fmt', 'json3');
	return parsed.toString();
}
