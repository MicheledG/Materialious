import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayLabel } from '../src/lib/dayLabel.ts';

const now = new Date(2026, 2, 10, 0, 30);

test('the last two days are named, across midnight', () => {
	assert.equal(dayLabel(new Date(2026, 2, 10, 0, 5), 'en', now), 'Today');
	assert.equal(dayLabel(new Date(2026, 2, 9, 23, 55), 'en', now), 'Yesterday');
	assert.equal(dayLabel(new Date(2026, 2, 9, 1), 'it', now), 'Ieri');
});

test('older days show their date, with the year only when it differs', () => {
	assert.equal(dayLabel(new Date(2026, 2, 1), 'en', now), 'March 1');
	assert.equal(dayLabel(new Date(2025, 11, 31), 'en', now), 'December 31, 2025');
});
