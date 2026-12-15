import assert from 'node:assert/strict';
import { test } from 'node:test';

import { urlsToKeep } from '../src/lib/offlineUrls.ts';

test('only the app origin hashed chunks, styles and the font are kept', () => {
	const origin = 'https://app.example';
	const kept = urlsToKeep(
		[
			'https://app.example/_app/immutable/chunks/abc.js',
			'https://app.example/_app/immutable/assets/shell.css?v=1',
			'https://app.example/inter.ttf',
			'https://app.example/_app/version.json',
			'https://app.example/_app/env.js',
			'https://other.example/_app/immutable/chunks/abc.js',
			'https://i.ytimg.com/vi/x/mq.jpg',
			'https://app.example/api/v1/videos/x',
			'not a url \u0000',
			'https://app.example/_app/immutable/chunks/abc.js'
		],
		origin
	);
	assert.deepEqual(kept, [
		'/_app/immutable/chunks/abc.js',
		'/_app/immutable/assets/shell.css',
		'/inter.ttf'
	]);
});
