import assert from 'node:assert/strict';
import { KEYVALUE_CHUNK } from '../src/lib/feed/engine/constants.ts';
import { test } from 'node:test';

import {
	layoutSections,
	planWrites,
	readChunks,
	reasonText,
	toCandidate
} from '../src/lib/feed/homeModel.ts';
import { joinChunks } from '../src/lib/feed/engine/profile.ts';

const item = (videoId: string) => ({ videoId, reason: 'subscribed' }) as never;

test('toCandidate needs an id and a channel', () => {
	assert.equal(toCandidate({ videoId: 'a' }, 'subscription'), undefined);
	assert.equal(toCandidate({ authorId: 'c' }, 'subscription'), undefined);
});

test('toCandidate converts seconds to ms and keeps the seed', () => {
	const c = toCandidate(
		{ videoId: 'a', authorId: 'c', title: 't', published: 100, lengthSeconds: 600 },
		'relatedRecent',
		'seed'
	);
	assert.equal(c?.publishedMs, 100000);
	assert.equal(c?.seedVideoId, 'seed');
	assert.equal(c?.isShort, false);
});

test('a related video of a minute or less is a Short', () => {
	assert.equal(
		toCandidate({ videoId: 'a', authorId: 'c', lengthSeconds: 45 }, 'trending')?.isShort,
		true
	);
});

test('layoutSections puts shelves after the head of For you', () => {
	const many = Array.from({ length: 20 }, (_, i) => item(`v${i}`));
	const sections = [
		{ kind: 'forYou', items: many },
		{ kind: 'continue', items: [item('c1')] },
		{ kind: 'explore', items: [item('e1')] },
		{ kind: 'because', seed: { videoId: 's', title: 'S' }, items: [] }
	] as never;
	const blocks = layoutSections(sections, 12);
	assert.deepEqual(
		blocks.map((b) => b.kind + (b.kind === 'shelf' ? `:${b.section.kind}` : '')),
		['shelf:continue', 'grid', 'shelf:explore', 'grid']
	);
	assert.equal(blocks[1].items.length, 12);
	assert.equal(blocks[3].items.length, 8);
});

test('layoutSections with nothing yields nothing', () => {
	assert.deepEqual(layoutSections([]), []);
});

test('reasonText maps codes to keys', () => {
	assert.deepEqual(reasonText('subscribed'), { key: 'newUi.why.subscribed' });
	assert.deepEqual(reasonText('topic:chess openings'), {
		key: 'newUi.why.topic',
		param: 'topic',
		value: 'chess openings'
	});
	assert.deepEqual(reasonText('because:abc'), {
		key: 'newUi.why.because',
		param: 'video',
		value: 'abc'
	});
	assert.equal(reasonText('weird').key, 'newUi.why.explore');
});

test('planWrites and readChunks round trip, and stale rows are listed', () => {
	const text = 'x'.repeat(4500);
	const { rows, remove } = planWrites(text, 5);
	assert.equal(rows.length, 4);
	assert.deepEqual(remove, ['feedProfile.3', 'feedProfile.4']);
	const map = new Map(rows);
	const chunks = readChunks((k) => map.get(k));
	assert.ok(chunks);
	assert.equal(joinChunks(chunks!), text);
});

test('readChunks refuses an incomplete set', () => {
	assert.equal(
		readChunks(() => undefined),
		null
	);
	const map = new Map([
		['feedProfile.n', '2'],
		['feedProfile.0', 'a']
	]);
	assert.equal(
		readChunks((k) => map.get(k)),
		null
	);
});

test('rows the server already holds as they are are not written back', () => {
	const text = 'a'.repeat(KEYVALUE_CHUNK) + 'b'.repeat(100);
	const held = new Map([
		['feedProfile.0', 'a'.repeat(KEYVALUE_CHUNK)],
		['feedProfile.n', '2']
	]);
	const plan = planWrites(text, 2, (key) => held.get(key));
	assert.deepEqual(
		plan.rows.map(([key]) => key),
		['feedProfile.1']
	);
	assert.equal(plan.count, 2);
	assert.deepEqual(plan.remove, []);
});
