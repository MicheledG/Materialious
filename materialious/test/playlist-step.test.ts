import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	nextInPlaylist,
	previousInPlaylist,
	shuffledNext
} from '../src/lib/player/playlistStep.ts';

const ids = ['a', 'b', 'c'];

test('next follows the playlist order and ends at the last entry', () => {
	assert.equal(nextInPlaylist(ids, 'a', false), 'b');
	assert.equal(nextInPlaylist(ids, 'c', false), undefined);
	assert.equal(nextInPlaylist(ids, 'c', true), 'a');
	assert.equal(nextInPlaylist(ids, 'x', false), undefined);
});

test('previous walks back one entry at a time', () => {
	assert.equal(previousInPlaylist(ids, 'c', false), 'b');
	assert.equal(previousInPlaylist(ids, 'b', false), 'a');
	assert.equal(previousInPlaylist(ids, 'a', false), undefined);
	assert.equal(previousInPlaylist(ids, 'a', true), 'c');
	assert.equal(previousInPlaylist(ids, 'x', true), undefined);
});

test('shuffle never picks the entry that just played, unless it is alone', () => {
	for (const at of [0, 0.3, 0.6, 0.999])
		assert.notEqual(
			shuffledNext(ids, 'b', () => at),
			'b'
		);
	assert.equal(
		shuffledNext(ids, 'b', () => 0.999),
		'c'
	);
	assert.equal(
		shuffledNext(['a'], 'a', () => 0.5),
		'a'
	);
	assert.equal(shuffledNext([], 'a'), undefined);
});
