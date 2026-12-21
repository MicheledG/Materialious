// SponsorBlock skip modes per category (the synced setting `sponsorBlockCategoriesv2`) and the
// decision of what to do at a playback position. Pure: the player and the tests drive it.

/** `automatic` skips and shows a notice, `manual` shows a Skip button, `timeline` only draws the bar. */
export type SponsorMode = 'automatic' | 'manual' | 'timeline';
export type SponsorCategories = Record<string, SponsorMode | undefined>;

/** Categories in the order the settings list them. */
export const SPONSOR_CATEGORY_IDS = [
	'sponsor',
	'selfpromo',
	'interaction',
	'intro',
	'outro',
	'preview',
	'filler',
	'music_offtopic'
] as const;

/** The i18n key of each category's name. */
export const SPONSOR_CATEGORY_LABEL_KEYS: Record<string, string> = {
	sponsor: 'layout.sponsors.sponsor',
	selfpromo: 'layout.sponsors.unpaidSelfPromotion',
	interaction: 'layout.sponsors.interactionReminder',
	intro: 'layout.sponsors.intermissionIntroAnimation',
	outro: 'layout.sponsors.credits',
	preview: 'layout.sponsors.preViewRecapHook',
	filler: 'layout.sponsors.tangentJokes',
	music_offtopic: 'layout.sponsors.musicOffTopic'
};

/** What a device uses until the setting has been stored (also what the Android app uses). */
export function defaultSponsorCategories(): SponsorCategories {
	return { sponsor: 'automatic', selfpromo: 'automatic', interaction: 'automatic' };
}

const MODES: readonly string[] = ['automatic', 'manual', 'timeline'];

/**
 * A stored value read back as categories: anything that is not a category to mode object is the
 * default, entries with an unknown mode are dropped. An empty object stays empty (all off).
 */
export function parseSponsorCategories(raw: unknown): SponsorCategories {
	let value = raw;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return defaultSponsorCategories();
		}
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return defaultSponsorCategories();
	}
	const result: SponsorCategories = {};
	for (const [category, mode] of Object.entries(value)) {
		if (typeof mode === 'string' && MODES.includes(mode)) result[category] = mode as SponsorMode;
	}
	return result;
}

/** A copy of `current` with `category` set to `mode`; `disabled` removes the entry. */
export function withSponsorMode(
	current: SponsorCategories,
	category: string,
	mode: SponsorMode | 'disabled'
): SponsorCategories {
	const next = { ...current };
	if (mode === 'disabled') delete next[category];
	else next[category] = mode;
	return next;
}

/** What a press on a category's row does where there is no menu (the TV): off, button, automatic. */
export function nextSponsorMode(current: SponsorMode | undefined): SponsorMode | 'disabled' {
	if (current === 'manual') return 'automatic';
	if (current === 'automatic' || current === 'timeline') return 'disabled';
	return 'manual';
}

export interface SkipSegment {
	category: string;
	startTime: number;
	endTime: number;
	UUID?: string;
}

export type SkipDecision =
	| { kind: 'none' }
	| { kind: 'skip'; segment: SkipSegment }
	| { kind: 'offer'; segment: SkipSegment };

export const segmentKey = (segment: SkipSegment): string =>
	segment.UUID ?? `${segment.category}:${segment.startTime}-${segment.endTime}`;

/** Where playback lands after a skip, and where an undo returns to. */
export const skipTarget = (segment: SkipSegment): number => segment.endTime + 1;
export const undoTarget = (segment: SkipSegment): number => segment.startTime;

/**
 * A set that decodes from the keyframe before a seek can report that earlier time once the seek
 * is done (a Samsung TV did: a skip to 394.5 s came back as 390.9 s, inside the segment again,
 * and the skip ran in a loop). A skip that lands back inside its segment within this window is
 * retried a little further on, never twice at the same target.
 */
const RETRY_WINDOW_MS = 4000;
const RETRY_EXTRA_SECONDS = [0, 1.5, 3.5, 6];

/** Remembers the segments the viewer undid, so they are not skipped a second time. */
export function createSkipTracker() {
	const undone = new Set<string>();
	const recent = new Map<string, { at: number; attempts: number }>();
	return {
		/**
		 * Where to seek for a skip of `segment` made at `now` (milliseconds), or null when the
		 * set kept landing back inside it: the segment is then left to play.
		 */
		skipTarget(segment: SkipSegment, now: number): number | null {
			const key = segmentKey(segment);
			const last = recent.get(key);
			const attempts = last && now - last.at < RETRY_WINDOW_MS ? last.attempts + 1 : 0;
			if (attempts >= RETRY_EXTRA_SECONDS.length) {
				undone.add(key);
				recent.delete(key);
				return null;
			}
			recent.set(key, { at: now, attempts });
			return skipTarget(segment) + RETRY_EXTRA_SECONDS[attempts];
		},
		decide(
			position: number,
			segments: readonly SkipSegment[],
			categories: SponsorCategories
		): SkipDecision {
			const segment = segments.find(
				(candidate) =>
					(categories[candidate.category] === 'automatic' ||
						categories[candidate.category] === 'manual') &&
					position >= candidate.startTime &&
					position <= candidate.endTime
			);
			if (!segment) return { kind: 'none' };
			if (categories[segment.category] === 'manual') return { kind: 'offer', segment };
			if (undone.has(segmentKey(segment))) return { kind: 'none' };
			return { kind: 'skip', segment };
		},
		undo(segment: SkipSegment) {
			undone.add(segmentKey(segment));
		},
		reset() {
			undone.clear();
			recent.clear();
		}
	};
}

/**
 * Whether an automatic skip may happen now. Not before the picture is playing (a skip at the
 * first timeupdate moves the playhead before the first frame is out), and, for the first second
 * of it, only for a segment that truly starts at the beginning: one that starts a moment later is
 * left until the picture has settled, and the playhead is checked again at the next update.
 */
export const SKIP_SETTLE_MS = 1000;
/** A segment this close to 0 starts at the beginning. */
export const SKIP_AT_START_SECONDS = 0.1;

export function mayAutoSkip(
	segment: SkipSegment,
	/** `performance.now()` when the picture started playing, or undefined before it did. */
	playingSince: number | undefined,
	now: number
): boolean {
	if (playingSince === undefined) return false;
	if (segment.startTime <= SKIP_AT_START_SECONDS) return true;
	return now - playingSince >= SKIP_SETTLE_MS;
}
