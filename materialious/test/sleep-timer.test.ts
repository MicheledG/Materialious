import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createSleepTimer, type SleepTimer } from '../src/lib/player/sleepTimer.ts';

test('the timer warns, ends once and forgets itself, whoever is watching', () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	const calls: string[] = [];
	const timer = createSleepTimer({
		onEnd: () => calls.push('end'),
		onWarning: () => calls.push('warning')
	});
	let state: SleepTimer | undefined;
	timer.subscribe((value) => (state = value));

	timer.start(60);
	assert.deepEqual(state, { duration: 60, endsAt: 60_000 });
	mock.timers.tick(50_000);
	assert.deepEqual(calls, ['warning']);
	mock.timers.tick(10_000);
	assert.deepEqual(calls, ['warning', 'end']);
	assert.equal(state, undefined);

	timer.start(60);
	timer.stop();
	mock.timers.tick(120_000);
	assert.deepEqual(calls, ['warning', 'end']);
	mock.timers.reset();
});
