// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extractNumber } from '../src/lib/numbers.ts';

test('whole counts are read with any grouping mark', () => {
	assert.equal(extractNumber('1,234,567 views'), 1234567);
	assert.equal(extractNumber('1.234.567 visualizzazioni'), 1234567);
	assert.equal(extractNumber('90 watching'), 90);
	assert.equal(extractNumber('#3'), 3);
});

test('short counts keep their scale', () => {
	assert.equal(extractNumber('15.8M subscribers'), 15_800_000);
	assert.equal(extractNumber('5,4K'), 5400);
	assert.equal(extractNumber('158K subscribers'), 158_000);
	assert.equal(extractNumber('1.05M'), 1_050_000);
	assert.equal(extractNumber('2B'), 2_000_000_000);
	assert.equal(extractNumber('1,234K'), 1_234_000);
});

test('a word that starts like a scale is only a word', () => {
	assert.equal(extractNumber('12 mga view'), 12);
	assert.equal(extractNumber('3 KB'), 3);
	assert.ok(Number.isNaN(extractNumber('No views')));
	assert.ok(Number.isNaN(extractNumber('')));
});
