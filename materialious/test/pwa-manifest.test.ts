// The installed web app's identity: the logo's colours and the icons the manifest names.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');

function pngSize(file: string): [number, number] {
	const bytes = readFileSync(new URL(`../static/${file}`, import.meta.url));
	assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
	return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test('the manifest uses the logo colours, not the old purple', () => {
	assert.match(config, /theme_color: '#2A1480'/);
	assert.match(config, /background_color: '#0D0530'/);
	assert.doesNotMatch(config, /8936FF/i);
});

test('every icon the manifest lists exists at its declared size', () => {
	for (const [, src, size] of config.matchAll(/sizes: '(\d+)x\d+',\s*src: '([^']+)'/g).map(
		(m) => [m[0], m[2], Number(m[1])] as const
	)) {
		assert.deepEqual(pngSize(src), [size, size], src);
	}
});

test('shortcuts point at routes that exist', () => {
	for (const [, url] of config.matchAll(/url: '(\/[a-z]+)'/g)) {
		assert.ok(['/subscriptions', '/playlists', '/library', '/history'].includes(url), url);
	}
});
