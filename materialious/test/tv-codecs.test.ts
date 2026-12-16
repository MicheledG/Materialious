// The Tizen video codec order (src/lib/player/tvCodecs.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	isRefusedMime,
	parseCodecOrder,
	TIZEN_CODEC_ORDER,
	tvCodecOrder,
	tvVideoPreference,
	withCodecAliases
} from '../src/lib/player/tvCodecs.ts';

test('the default order puts the hardware codecs first and leaves AV1 out', () => {
	assert.deepEqual([...TIZEN_CODEC_ORDER], ['avc1', 'vp09']);
	assert.deepEqual(
		tvVideoPreference(TIZEN_CODEC_ORDER).map((entry) => entry.codec),
		['avc1', 'vp09', 'vp9']
	);
});

test('a VP9 entry also names the spelling YouTube writes in its DASH manifest', () => {
	assert.deepEqual(
		tvVideoPreference(['vp09', 'avc1']).map((entry) => entry.codec),
		['vp09', 'vp9', 'avc1']
	);
	assert.deepEqual(withCodecAliases(['av01']), ['av01']);
});

test('a stored order is read, unknown names are dropped, empty falls back', () => {
	assert.deepEqual(parseCodecOrder('vp09, avc1'), ['vp09', 'avc1']);
	assert.deepEqual(parseCodecOrder('AV01 vp09 nonsense'), ['av01', 'vp09']);
	assert.equal(parseCodecOrder('nonsense'), undefined);
	assert.equal(parseCodecOrder(''), undefined);
	assert.equal(parseCodecOrder(null), undefined);
	assert.deepEqual([...tvCodecOrder('nonsense')], ['avc1', 'vp09']);
	assert.deepEqual([...tvCodecOrder('vp09,avc1')], ['vp09', 'avc1']);
});

test('AV1 is refused unless the order names it; other codecs never are', () => {
	assert.equal(isRefusedMime('video/mp4; codecs="av01.0.08M.08"', ['avc1', 'vp09']), true);
	assert.equal(isRefusedMime('video/webm; codecs="av01.0.05M.08"', ['avc1']), true);
	assert.equal(isRefusedMime('video/mp4; codecs="av01.0.08M.08"', ['av01', 'avc1']), false);
	assert.equal(isRefusedMime('video/mp4; codecs="avc1.640028"', ['vp09']), false);
	assert.equal(isRefusedMime('video/webm; codecs="vp09.00.40.08"', ['avc1']), false);
	assert.equal(isRefusedMime('audio/mp4; codecs="mp4a.40.2"', ['avc1']), false);
	assert.equal(isRefusedMime('video/mp4; codecs="avc1.640028, mp4a.40.2"', ['avc1']), false);
});
