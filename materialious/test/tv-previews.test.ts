// The seek preview lookup of the TV player (src/lib/tv/storyboard.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { previewAt, type Previews } from '../src/lib/tv/previewLookup.js';

const tile = (index: number) => ({
	url: 'sheet0.jpg',
	startTime: index * 5,
	endTime: index * 5 + 5,
	width: 160,
	height: 90,
	index,
	xCoord: (index % 4) * 160,
	yCoord: Math.floor(index / 4) * 90
});
const previews: Previews = { tiles: [0, 1, 2, 3, 4, 5, 6, 7].map(tile), sheets: { 'sheet0.jpg': 640 } };

test('the tile for a time is the last one that starts at or before it', () => {
	assert.equal(previewAt(previews, 0)?.x, 0);
	assert.equal(previewAt(previews, 7)?.x, 160);
	assert.equal(previewAt(previews, 21)?.x, 0);
	assert.equal(previewAt(previews, 21)?.y, 90);
});

test('a time past the end shows the last tile, and no storyboard shows none', () => {
	assert.equal(previewAt(previews, 9999)?.x, 480);
	assert.equal(previewAt(undefined, 3), undefined);
	assert.equal(previewAt(previews, 3)?.sheet, 640);
});
