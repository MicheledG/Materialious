import assert from 'node:assert/strict';
import { test } from 'node:test';
import { videoAge } from '../src/lib/age.ts';
import { rendererStats } from '../src/lib/api/youtubejs/lockup.ts';
import { countText } from '../src/lib/countText.ts';

const card = { countText: '', badges: [] };
const t = (key: string, options?: Record<string, unknown>) =>
	options ? `${key} ${options.date}` : key;

test('a live is told by its badge, its overlay or its viewers', () => {
	const badge = { ...card, badges: [{ style: 'BADGE_STYLE_TYPE_LIVE_NOW' }] };
	assert.equal(rendererStats(badge).liveNow, true);
	assert.equal(rendererStats({ ...card, badges: [{ label: 'LIVE' }] }).liveNow, true);
	assert.equal(rendererStats({ ...card, overlayStyle: 'LIVE' }).liveNow, true);
	assert.equal(rendererStats({ ...card, countText: '1,234 watching' }).liveNow, true);
	// No mark at all is not a live, whatever youtubei says of a card without an overlay.
	assert.equal(rendererStats(card).liveNow, false);
});

test('a scheduled video is upcoming, never live, with its start in seconds', () => {
	const found = rendererStats({
		countText: '12 waiting',
		badges: [{ label: 'LIVE' }],
		upcoming: new Date(1_800_000_000_000)
	});
	assert.deepEqual(found, { liveNow: false, isUpcoming: true, startsAt: 1_800_000_000 });
	assert.equal(rendererStats({ ...card, upcoming: new Date(NaN) }).startsAt, 0);
	assert.deepEqual(countText({ viewCountText: '12 waiting' }), { kind: 'waiting', value: 12 });
});

test('a scheduled card says when, even once the start is overdue', () => {
	const video = { isUpcoming: true, published: 1_800_000_000 };
	for (const now of [0, 1_900_000_000_000])
		assert.match(videoAge(video, 'en', now, t), /^newUi\.scheduledFor .*Jan/);
});
