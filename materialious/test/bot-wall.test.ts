// Run with: node --test test/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	COOLDOWN_MAX_SECONDS,
	isBotWall,
	isBotWallBody,
	isSorryUrl,
	WallCooldown,
	WALLED_MEMO_MS,
	WalledMemo
} from '../src/lib/youtube/botWall.ts';

const status = (playabilityStatus: object) => ({ playabilityStatus });

test('LOGIN_REQUIRED that talks about bots is a wall', () => {
	assert.equal(
		isBotWall(status({ status: 'LOGIN_REQUIRED', reason: "Sign in to confirm you're not a bot" })),
		true
	);
});

test('LOGIN_REQUIRED with no reason is a wall', () => {
	assert.equal(isBotWall(status({ status: 'LOGIN_REQUIRED' })), true);
});

test('"protect our community" is a wall whatever the status', () => {
	assert.equal(
		isBotWall(
			status({ status: 'UNPLAYABLE', reason: 'Sign in to help protect our community' })
		),
		true
	);
});

test('an age gate or a private video is not a wall', () => {
	assert.equal(
		isBotWall(status({ status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm your age' })),
		false
	);
	assert.equal(isBotWall(status({ status: 'ERROR', reason: 'Video unavailable' })), false);
	assert.equal(isBotWall(status({ status: 'OK' })), false);
	assert.equal(isBotWall(undefined), false);
	assert.equal(isBotWall({}), false);
});

test('the /sorry/ redirect is a wall', () => {
	assert.equal(isSorryUrl('https://www.google.com/sorry/index?continue=x'), true);
	assert.equal(isSorryUrl('https://consent.google.it/sorry/index'), true);
	assert.equal(isSorryUrl('https://www.youtube.com/watch?v=abc'), false);
	assert.equal(isSorryUrl(undefined), false);
});

test('the bot-check page body is a wall', () => {
	assert.equal(isBotWallBody('<p>This helps protect our community</p>'), true);
	assert.equal(isBotWallBody('<html>a video</html>'), false);
});

test('the pause grows 60, 120, 240 ... up to 1800 seconds', () => {
	let now = 0;
	const cooldown = new WallCooldown(() => now);
	const pauses: number[] = [];
	for (let i = 0; i < 8; i++) {
		pauses.push(cooldown.trip());
		now += 1;
	}
	assert.deepEqual(pauses, [60, 120, 240, 480, 960, 1800, 1800, 1800]);
	assert.equal(COOLDOWN_MAX_SECONDS, 1800);
});

test('the pause is active until it ends, and one good answer resets it', () => {
	let now = 1_000_000;
	const cooldown = new WallCooldown(() => now);
	assert.equal(cooldown.active(), false);
	cooldown.trip();
	assert.equal(cooldown.active(), true);
	assert.equal(cooldown.remainingSeconds(), 60);
	now += 59_000;
	assert.equal(cooldown.active(), true);
	now += 1_000;
	assert.equal(cooldown.active(), false);
	cooldown.trip();
	cooldown.clear();
	assert.equal(cooldown.active(), false);
	assert.equal(cooldown.trip(), 60);
});

test('a refused video is remembered for 90 seconds only', () => {
	let now = 0;
	const memo = new WalledMemo(() => now);
	memo.add('aaaaaaaaaaa');
	assert.equal(memo.has('aaaaaaaaaaa'), true);
	assert.equal(memo.has('bbbbbbbbbbb'), false);
	now += WALLED_MEMO_MS - 1;
	assert.equal(memo.has('aaaaaaaaaaa'), true);
	now += 1;
	assert.equal(memo.has('aaaaaaaaaaa'), false);
});
