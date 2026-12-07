// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
//
// A stream whose signed URLs the server refuses (403, "expire"): the player
// fetches the video's player data again once, and gives up visibly if the
// fresh URLs are refused too, instead of retrying the same address forever.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	isExpiredStreamRefusal,
	refusedStatus,
	streamFailureAction
} from '../src/lib/player/streamRecovery.ts';

const BAD_HTTP_STATUS = 1001;
const EXPIRED_403 = { code: BAD_HTTP_STATUS, status: 403, reason: 'Signature expire: 1765022399' };

function action(
	failure: Parameters<typeof streamFailureAction>[0],
	expiredRefusals: number,
	reloadAttempted = false
) {
	return streamFailureAction(failure, { expiredRefusals, reloadAttempted });
}

test('Shaka reports the refused status first in the error data', () => {
	assert.equal(
		refusedStatus({
			code: BAD_HTTP_STATUS,
			data: ['/companion/videoplayback?itag=251', 403, 'Forbidden', {}, 1]
		}),
		403
	);
	assert.equal(refusedStatus({ code: BAD_HTTP_STATUS, data: ['/x', 401, '', {}, 0] }), 401);
	assert.equal(refusedStatus({ data: [] }), undefined);
	assert.equal(refusedStatus(new Error('network')), undefined);
});

test('a 403 that says the signature expired is a dead stream URL', () => {
	assert.ok(isExpiredStreamRefusal(EXPIRED_403));
	assert.ok(isExpiredStreamRefusal({ code: BAD_HTTP_STATUS, status: 403, reason: 'Forbidden' }));
	assert.ok(
		isExpiredStreamRefusal({ code: BAD_HTTP_STATUS, status: 403, reason: 'expire=1765022399' })
	);
});

test("a 401 is the session's, not the URL's", () => {
	assert.ok(!isExpiredStreamRefusal({ code: BAD_HTTP_STATUS, status: 401, reason: 'expire=1' }));
});

test('refusals the URL cannot explain are left to the ordinary retries', () => {
	assert.ok(!isExpiredStreamRefusal({ code: 1003, status: 403, reason: 'expire=1' }));
	assert.ok(!isExpiredStreamRefusal({ code: BAD_HTTP_STATUS, status: 404, reason: 'expire=1' }));
	assert.ok(!isExpiredStreamRefusal({ code: BAD_HTTP_STATUS, status: 403 }));
	assert.ok(!isExpiredStreamRefusal({ code: BAD_HTTP_STATUS, status: 500 }));
});

test('one expired refusal still lets Shaka retry', () => {
	assert.equal(action(EXPIRED_403, 0), 'retry');
});

test('a whole round of expired refusals fetches the player data again, once', () => {
	assert.equal(action(EXPIRED_403, 1), 'refresh');
	// The fetch already happened: the fresh URLs are refused too.
	assert.equal(action(EXPIRED_403, 1, true), 'give-up');
	assert.equal(action(EXPIRED_403, 12, true), 'give-up');
});

test('a refused reload does not loop, and nothing refreshes a healthy stream', () => {
	assert.equal(action(EXPIRED_403, 1, true), 'give-up');
	assert.equal(action({ code: BAD_HTTP_STATUS, status: 401, reason: 'expire=1' }, 5), 'retry');
	assert.equal(action({ code: 1003, status: 403, reason: 'expire=1' }, 5), 'retry');
});
