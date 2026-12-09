import assert from 'node:assert/strict';
import test from 'node:test';
import { isEmptyCommentsError } from '../src/lib/api/youtubejs/continuation.ts';

test('the missing comment section is read as an empty list', () => {
	assert.equal(
		isEmptyCommentsError(new Error('The comments page did not have any content')),
		true
	);
});

test('other failures still throw', () => {
	assert.equal(isEmptyCommentsError(new Error('Network down')), false);
	assert.equal(isEmptyCommentsError('The comments page did not have any content'), false);
});
