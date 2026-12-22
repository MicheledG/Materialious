import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const src = path.join(import.meta.dirname, '../src');

function flatten(tree: object, prefix = ''): Map<string, string> {
	const out = new Map<string, string>();
	for (const [key, value] of Object.entries(tree)) {
		if (typeof value === 'string') out.set(prefix + key, value);
		else
			for (const [inner, text] of flatten(value as object, `${prefix}${key}.`))
				out.set(inner, text);
	}
	return out;
}

const locale = (name: string) =>
	flatten(JSON.parse(readFileSync(path.join(src, `lib/i18n/locales/${name}.json`), 'utf8')));
const en = locale('en');

const PLURAL = /_(zero|one|two|few|many|other)$/;

test('it.json has every key of en.json, with the same placeholders', () => {
	const it = locale('it');
	const placeholders = (text: string) => (text.match(/{{[^}]*}}/g) ?? []).sort();
	const wrong: string[] = [];
	for (const [key, text] of en) {
		const translated = it.get(key);
		if (translated === undefined) wrong.push(`missing: ${key}`);
		else if (placeholders(translated).join() !== placeholders(text).join())
			wrong.push(`placeholders: ${key}`);
	}
	// A plural form Italian has and English spells out another way still needs its pair.
	for (const key of it.keys())
		if (
			PLURAL.test(key) &&
			!en.has(key) &&
			!en.has(`${key.replace(PLURAL, '')}_other`) &&
			!en.has(key.replace(PLURAL, ''))
		)
			wrong.push(`unknown: ${key}`);
	assert.deepEqual(wrong, []);
});
