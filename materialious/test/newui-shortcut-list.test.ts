import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keyParts, shortcutGroups } from '../src/lib/newui/shortcutList.ts';
import { defaultKeybinds } from '../src/lib/stores/keybinds.ts';

test('a combo reads as its caps', () => {
	assert.deepEqual(keyParts('shift+left'), ['Shift', '←']);
	assert.deepEqual(keyParts('k'), ['K']);
	assert.deepEqual(keyParts('space'), ['Space']);
	assert.deepEqual(keyParts('ctrl+k'), ['Ctrl', 'K']);
	assert.deepEqual(keyParts('?'), ['?']);
});

test('the list follows a rebound key and has no empty row', () => {
	const groups = shortcutGroups({ ...defaultKeybinds, toggleFullscreen: 'x' });
	const rows = groups.flatMap((group) => group.rows);
	assert.deepEqual(rows.find((row) => row.label === 'layout.binds.toggleFullscreen')?.keys, ['x']);
	assert.ok(rows.every((row) => row.keys.length > 0 && row.keys.every((key) => key.length > 0)));
});
