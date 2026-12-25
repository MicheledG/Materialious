import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	searchOptionsFromParams,
	searchParamsWith,
	searchStoreKey,
	youtubeSearchFilters
} from '../src/lib/searchParams.ts';

const from = (query: string) => searchOptionsFromParams(new URLSearchParams(query));

test('the address gives back the filters, always from the first page', () => {
	assert.deepEqual(from('type=channel&sort_by=view_count&date=week&page=7'), {
		type: 'channel',
		sort_by: 'view_count',
		date: 'week',
		page: '1'
	});
	assert.deepEqual(from('type=nonsense'), { type: 'all', sort_by: 'relevance', page: '1' });
});

test('a filter is written into the address and a default leaves it', () => {
	const params = new URLSearchParams('type=video');
	assert.equal(searchParamsWith(params, 'date', 'today'), '?type=video&date=today');
	assert.equal(searchParamsWith(params, 'type', 'all'), '');
	assert.equal(params.toString(), 'type=video');
});

test('every set of filters has its own cache entry', () => {
	assert.equal(searchStoreKey(from(''), 'cats'), 'allcats');
	assert.notEqual(searchStoreKey(from('date=week'), 'cats'), searchStoreKey(from(''), 'cats'));
});

test('the YouTube.js search is told the type and one of its two orders', () => {
	assert.deepEqual(youtubeSearchFilters(from('type=playlist')), {
		type: 'playlist',
		prioritize: 'relevance'
	});
	assert.equal(youtubeSearchFilters(from('sort_by=upload_date')).prioritize, 'popularity');
});
