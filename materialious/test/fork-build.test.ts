import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORK_NAME, forkBuildId, forkBuildLine, utcDate } from '../src/lib/forkBuild.ts';

test('utcDate prints the UTC day, zero-padded', () => {
	assert.equal(utcDate(new Date(Date.UTC(2026, 11, 7, 23, 59, 59))), '2026-12-07');
	assert.equal(utcDate(new Date(Date.UTC(2027, 0, 5, 0, 0, 0))), '2027-01-05');
});

test('forkBuildId joins version, short sha and build date', () => {
	assert.equal(forkBuildId('1.19.9', 'ab12cd3', '2026-12-07'), '1.19.9-fork.ab12cd3 (2026-12-07)');
});

test('forkBuildId is undefined when a part is missing or blank', () => {
	assert.equal(forkBuildId(undefined, 'ab12cd3', '2026-12-07'), undefined);
	assert.equal(forkBuildId('1.19.9', '', '2026-12-07'), undefined);
	assert.equal(forkBuildId('1.19.9', 'ab12cd3', '  '), undefined);
});

test('forkBuildLine names the fork only when there is a build id', () => {
	assert.equal(
		forkBuildLine('1.19.9-fork.ab12cd3 (2026-12-07)'),
		'Fork build: 1.19.9-fork.ab12cd3 (2026-12-07)'
	);
	assert.equal(forkBuildLine(undefined), undefined);
	assert.equal(forkBuildLine(''), undefined);
});

test('the fork has a name', () => {
	assert.equal(FORK_NAME, 'MicheledG fork');
});
