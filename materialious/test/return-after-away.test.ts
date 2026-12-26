import assert from 'node:assert/strict';
import test from 'node:test';
import { AWAY_MS, onReturnAfterAway } from '../src/lib/returnAfterAway.ts';

test('only a return after a minute away is told', () => {
	const page = Object.assign(new EventTarget(), { hidden: false });
	let time = 0;
	let told = 0;
	const stop = onReturnAfterAway(
		() => told++,
		page,
		() => time
	);
	const turn = (hidden: boolean, at: number) => {
		page.hidden = hidden;
		time = at;
		page.dispatchEvent(new Event('visibilitychange'));
	};
	turn(true, 0);
	turn(false, AWAY_MS - 1);
	assert.equal(told, 0);
	turn(true, AWAY_MS);
	turn(false, AWAY_MS * 2);
	assert.equal(told, 1);
	stop();
	turn(true, AWAY_MS * 3);
	turn(false, AWAY_MS * 5);
	assert.equal(told, 1);
});
