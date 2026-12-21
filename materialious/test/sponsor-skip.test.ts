// SponsorBlock modes per category and the skip / undo decision (src/lib/player/sponsorSkip.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, writable } from 'svelte/store';

import {
	createSkipTracker,
	mayAutoSkip,
	defaultSponsorCategories,
	parseSponsorCategories,
	skipTarget,
	undoTarget,
	withSponsorMode
} from '../src/lib/player/sponsorSkip.ts';
import { bindStoreToBackend } from '../src/lib/externalSettings/bindStore.ts';

test('a never-set key means sponsor, selfpromo and interaction skip automatically', () => {
	assert.deepEqual(defaultSponsorCategories(), {
		sponsor: 'automatic',
		selfpromo: 'automatic',
		interaction: 'automatic'
	});
	assert.deepEqual(parseSponsorCategories(undefined), defaultSponsorCategories());
	assert.deepEqual(parseSponsorCategories(null), defaultSponsorCategories());
	assert.deepEqual(parseSponsorCategories('not json'), defaultSponsorCategories());
	assert.deepEqual(parseSponsorCategories([1]), defaultSponsorCategories());
});

test('every value an older version stored still parses', () => {
	const stored = { sponsor: 'manual', intro: 'timeline', outro: 'automatic' };
	assert.deepEqual(parseSponsorCategories(stored), stored);
	assert.deepEqual(parseSponsorCategories(JSON.stringify(stored)), stored);
	// An empty object is a stored "everything off", not a missing key.
	assert.deepEqual(parseSponsorCategories({}), {});
	// Unknown modes are dropped, the rest kept.
	assert.deepEqual(parseSponsorCategories({ sponsor: 'bogus', filler: 'manual' }), {
		filler: 'manual'
	});
});

test('setting a mode returns a copy and off removes the entry', () => {
	const defaults = defaultSponsorCategories();
	const next = withSponsorMode(defaults, 'sponsor', 'manual');
	assert.equal(next.sponsor, 'manual');
	assert.equal(defaults.sponsor, 'automatic');
	assert.deepEqual(withSponsorMode(next, 'sponsor', 'disabled'), {
		selfpromo: 'automatic',
		interaction: 'automatic'
	});
});

test('a change is written to the synced key and read back as the same object', async () => {
	const writes: string[] = [];
	const store = writable(defaultSponsorCategories());
	let remote: unknown = null;
	await bindStoreToBackend(store, {
		read: async () => remote,
		parse: (raw) => parseSponsorCategories(raw),
		write: async (text) => void writes.push(text),
		serialize: JSON.stringify,
		enabled: () => true
	});
	store.set(withSponsorMode(get(store), 'intro', 'manual'));
	assert.deepEqual(writes, [
		'{"sponsor":"automatic","selfpromo":"automatic","interaction":"automatic","intro":"manual"}'
	]);
	// Another device reads it back.
	remote = JSON.parse(writes[0]);
	const other = writable(defaultSponsorCategories());
	await bindStoreToBackend(other, {
		read: async () => remote,
		parse: (raw) => parseSponsorCategories(raw),
		write: async () => {},
		serialize: JSON.stringify,
		enabled: () => true
	});
	assert.deepEqual(get(other), JSON.parse(writes[0]));
});

const sponsor = { category: 'sponsor', startTime: 10, endTime: 20, UUID: 'a' };
const intro = { category: 'intro', startTime: 30, endTime: 40, UUID: 'b' };

test('automatic skips, manual offers, off and timeline do nothing', () => {
	const tracker = createSkipTracker();
	const categories = { sponsor: 'automatic', intro: 'manual', outro: 'timeline' } as const;
	assert.deepEqual(tracker.decide(5, [sponsor, intro], categories), { kind: 'none' });
	assert.deepEqual(tracker.decide(10, [sponsor, intro], categories), {
		kind: 'skip',
		segment: sponsor
	});
	assert.deepEqual(tracker.decide(35, [sponsor, intro], categories), {
		kind: 'offer',
		segment: intro
	});
	assert.deepEqual(tracker.decide(15, [sponsor], { sponsor: 'timeline' }), { kind: 'none' });
	assert.deepEqual(tracker.decide(15, [sponsor], {}), { kind: 'none' });
	assert.equal(skipTarget(sponsor), 21);
});

test('undo returns to the segment start and the segment is not skipped again', () => {
	const tracker = createSkipTracker();
	const categories = { sponsor: 'automatic' } as const;
	assert.equal(tracker.decide(12, [sponsor], categories).kind, 'skip');
	tracker.undo(sponsor);
	assert.equal(undoTarget(sponsor), 10);
	assert.equal(tracker.decide(10, [sponsor], categories).kind, 'none');
	assert.equal(tracker.decide(14, [sponsor], categories).kind, 'none');
	// Another segment is still skipped, and a new video starts clean.
	assert.equal(
		tracker.decide(31, [sponsor, { ...intro, category: 'sponsor' }], categories).kind,
		'skip'
	);
	tracker.reset();
	assert.equal(tracker.decide(12, [sponsor], categories).kind, 'skip');
});

test('a skip that lands back inside its segment retries further on, then gives up', () => {
	const tracker = createSkipTracker();
	const categories = { sponsor: 'automatic' } as const;
	// A set that rewinds to its keyframe after the seek: the playhead is inside the segment again.
	assert.equal(tracker.skipTarget(sponsor, 1000), 21);
	assert.equal(tracker.skipTarget(sponsor, 1400), 22.5);
	assert.equal(tracker.skipTarget(sponsor, 1800), 24.5);
	assert.equal(tracker.skipTarget(sponsor, 2200), 27);
	assert.equal(tracker.skipTarget(sponsor, 2600), null);
	// Given up: the segment is left to play and is not skipped again on this video.
	assert.equal(tracker.decide(12, [sponsor], categories).kind, 'none');
	tracker.reset();
	assert.equal(tracker.decide(12, [sponsor], categories).kind, 'skip');
});

test('a skip long after the last one starts from the segment end again', () => {
	const tracker = createSkipTracker();
	assert.equal(tracker.skipTarget(sponsor, 1000), 21);
	assert.equal(tracker.skipTarget(sponsor, 1000 + 60_000), 21);
});

test('an automatic skip waits for the picture, and a segment after the start for its first second', () => {
	const intro = { category: 'intro', startTime: 0, endTime: 8 };
	const later = { category: 'sponsor', startTime: 0.9, endTime: 12 };
	// Before the first frame nothing is skipped, whatever the segment.
	assert.equal(mayAutoSkip(intro, undefined, 5000), false);
	assert.equal(mayAutoSkip(later, undefined, 5000), false);
	// A segment that starts at the beginning goes as soon as the picture plays.
	assert.equal(mayAutoSkip(intro, 5000, 5010), true);
	// One that starts a moment later waits out the first second of playing.
	assert.equal(mayAutoSkip(later, 5000, 5400), false);
	assert.equal(mayAutoSkip(later, 5000, 6000), true);
});
