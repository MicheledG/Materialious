import assert from 'node:assert/strict';
import { test } from 'node:test';
import { videoLength } from '../src/lib/numbers.ts';

test('a time never shows a 60th minute or second', () => {
	assert.equal(videoLength(3599.7), '1:00:00');
	assert.equal(videoLength(7199.7), '2:00:00');
	assert.equal(videoLength(59.6), '01:00');
	assert.equal(videoLength(0), '00:00');
	assert.equal(videoLength(3661), '1:01:01');
});
