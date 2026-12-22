import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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
const PREFIXES = /^(newUi|tv|player|layout|thumbnail|playlist)\.[\w.]*/;

const known = (key: string) =>
	en.has(key) ||
	['one', 'other'].some((form) => en.has(`${key}_${form}`)) ||
	// An object completed by a template string, `newUi.priority.${level}`.
	(key.endsWith('.') && [...en.keys()].some((entry) => entry.startsWith(key)));

/** The keys a source file names: the arguments of `$_(...)`, and literals under a known section. */
function keysIn(source: string): Set<string> {
	const keys = new Set<string>();
	// The key itself, or either side of a ternary that picks it.
	for (const [, argument] of source.matchAll(/(?:\$_|get\(_\))\(((?:[^(),]|\([^()]*\))*)/g))
		for (const [, , literal] of argument.matchAll(/(^\s*|\?\s*|:\s*)['"]([\w.]+)['"]/g))
			keys.add(literal);
	for (const [, , literal] of source.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
		const match = literal.match(PREFIXES);
		if (!match) continue;
		const rest = literal.slice(match[0].length);
		if (rest === '') keys.add(match[0]);
		else if (rest.startsWith('${') && match[0].endsWith('.')) keys.add(match[0]);
	}
	return keys;
}

test('every translation key the sources name exists in en.json', () => {
	const missing: string[] = [];
	for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
		if (!/\.(svelte|ts)$/.test(file)) continue;
		for (const key of keysIn(readFileSync(path.join(src, file), 'utf8')))
			if (!known(key)) missing.push(`${file}: ${key}`);
	}
	assert.deepEqual(missing, []);
});
