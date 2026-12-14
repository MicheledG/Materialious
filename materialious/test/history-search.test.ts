import assert from 'node:assert/strict';
import { test } from 'node:test';

import { filterHistory } from '../src/lib/historySearch.ts';

const videos = [
	{ title: 'Pasta alla gricia', author: 'Cucina di Marta' },
	{ title: 'Restauro di una Vespa', author: 'Passo Lento' },
	{ title: 'Il lievito madre', author: 'Cucina di Marta' }
];

test('history search matches the title or the channel, ignoring case and spaces', () => {
	assert.equal(filterHistory(videos, '  VESPA ').length, 1);
	assert.equal(filterHistory(videos, 'cucina').length, 2);
	assert.equal(filterHistory(videos, 'nothing here').length, 0);
});

test('an empty query keeps everything', () => {
	assert.equal(filterHistory(videos, '').length, 3);
	assert.equal(filterHistory(videos, '   ').length, 3);
});
