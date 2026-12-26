import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audioName, captionName, languageName, regionName } from '../src/lib/languageNames.ts';

const t = (key: string, options?: Record<string, unknown>) =>
	key === 'player.autoCaption' ? `${options?.language} (auto)` : key;

test('names are in the language of the reader, capitalised', () => {
	assert.equal(languageName('it', 'it', 'Italian'), 'Italiano');
	assert.equal(regionName('DE', 'it', 'Germany'), 'Germania');
	assert.equal(languageName('', 'it', 'Unknown'), 'Unknown');
});

test('caption and audio tracks are named by their language code', () => {
	const track = { url: '?kind=asr', label: 'English (auto-generated)', language_code: 'en' };
	assert.equal(captionName(track, 'it', t), 'Inglese (auto)');
	assert.equal(
		audioName('en', 'English original', 'it', 'English', t),
		'Inglese (player.originalAudio)'
	);
});

test('without Intl.DisplayNames the present name stays', () => {
	const real = Intl.DisplayNames;
	Object.assign(Intl, { DisplayNames: undefined });
	try {
		assert.equal(languageName('it', 'it', 'Italian'), 'Italian');
		assert.equal(
			captionName({ url: '', label: 'Italian', language_code: 'it' }, 'it', t),
			'Italian'
		);
	} finally {
		Object.assign(Intl, { DisplayNames: real });
	}
});
