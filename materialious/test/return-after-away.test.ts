import assert from 'node:assert/strict';
import test from 'node:test';
import { AWAY_MS, onReturnAfterAway } from '../src/lib/returnAfterAway.ts';

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

test('only a return after a minute away is told', async () => {
	const page = Object.assign(new EventTarget(), { hidden: false });
	let time = 0;
	let told = 0;
	const stop = onReturnAfterAway(
		() => told++,
		page,
		() => time,
		0
	);
	const turn = (hidden: boolean, at: number) => {
		page.hidden = hidden;
		time = at;
		page.dispatchEvent(new Event('visibilitychange'));
	};
	turn(true, 0);
	turn(false, AWAY_MS - 1);
	await settled();
	assert.equal(told, 0);
	turn(true, AWAY_MS);
	turn(false, AWAY_MS * 2);
	await settled();
	assert.equal(told, 1);
	stop();
	turn(true, AWAY_MS * 3);
	turn(false, AWAY_MS * 5);
	await settled();
	assert.equal(told, 1);
});

test('a wake that reports nothing is told by the clock', async () => {
	const page = Object.assign(new EventTarget(), { hidden: false });
	let time = 0;
	let told = 0;
	const stop = onReturnAfterAway(
		() => told++,
		page,
		() => time,
		0,
		10
	);
	await new Promise((resolve) => setTimeout(resolve, 25));
	assert.equal(told, 0);
	time = AWAY_MS * 10;
	await new Promise((resolve) => setTimeout(resolve, 25));
	assert.equal(told, 1);
	stop();
});
