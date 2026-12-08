// Checks what a finished build still asks of a Samsung Tizen 5.5 TV (Chromium 69):
//
//   node scripts/tizenCompatibility.mjs build-tizen
//
// Scripts are parsed with acorn at the TV's grammar (ES2017, plus the dynamic
// import and import.meta that came with modules) and scanned for APIs Chromium 69
// lacks. Stylesheets are read for properties, values and selectors that are newer
// than 69. It reports, it does not fix; `npm run build:tizen` is the build this
// should come out clean on.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import * as acorn from 'acorn';

const ECMA_VERSION = 2021;

// [pattern, what it is and the Chrome that shipped it]
const MODERN_APIS = [
	[/\bObject\.fromEntries\b/g, 'Object.fromEntries (Chrome 73)'],
	[/\bObject\.hasOwn\b/g, 'Object.hasOwn (Chrome 93)'],
	[/\bstructuredClone\b/g, 'structuredClone (Chrome 98)'],
	[/\bqueueMicrotask\b/g, 'queueMicrotask (Chrome 71)'],
	[/\.replaceAll\(/g, 'String.prototype.replaceAll (Chrome 85)'],
	[/\.matchAll\(/g, 'String.prototype.matchAll (Chrome 73)'],
	[/\.allSettled\(/g, 'Promise.allSettled (Chrome 76)'],
	[/\.findLast(?:Index)?\(/g, 'Array.prototype.findLast (Chrome 97) — defined by the polyfills'],
	[/\bPromise\.withResolvers\b/g, 'Promise.withResolvers (Chrome 119) — defined by the polyfills'],
	[/\bURL\.canParse\b/g, 'URL.canParse (Chrome 120) — defined by the polyfills'],
	[
		/\.(?:toSorted|toReversed|toSpliced)\(/g,
		'Array copy methods (Chrome 110) — defined by the polyfills'
	],
	[/\.flatMap\(/g, 'Array.prototype.flatMap (Chrome 69 — present)'],
	[/\.flat\(/g, 'Array.prototype.flat (Chrome 69 — present)'],
	[/\.at\(-?\d/g, 'Array.prototype.at (Chrome 92)'],
	// `crypto.randomUUID` (Chrome 92) is not listed: the app reaches it through
	// `randomUuid()` (src/lib/uuid.ts), which never names it literally, and the
	// Tizen build would rewrite it away if it did.
	[/\bAbortSignal\.timeout\b/g, 'AbortSignal.timeout (Chrome 103)'],
	[/\bResizeObserver\b/g, 'ResizeObserver (Chrome 64 — present)'],
	[
		/\bIntl\.(?:Locale|DisplayNames|ListFormat|RelativeTimeFormat|Segmenter)\b/g,
		'Intl constructors after Chrome 69'
	],
	[
		/\bnavigator\.(?:share|canShare|clipboard|wakeLock|userActivation)\b/g,
		'navigator device APIs after Chrome 69'
	],
	[/\bMediaSource\.isTypeSupported\b/g, 'MediaSource (TVs expose it where they play media)']
];

// [pattern, what it is, what Chromium 69 does with it]
const MODERN_CSS = [
	[
		/[;{]inset\s*:[^;}]*;/g,
		'inset (Chrome 87)',
		'ignored — the element keeps its default position'
	],
	[
		/[;{](?:width|height|min-width|min-height|padding|margin|top|left|right|bottom|font-size)\s*:[^;}]*\b(?:clamp|min|max)\(/g,
		'CSS math functions (Chrome 79)',
		'ignored — the declaration is dropped'
	],
	[/aspect-ratio\s*:[^;}]*;/g, 'aspect-ratio (Chrome 88)', 'dropped'],
	[/color-mix\(/g, 'color-mix() (Chrome 111)', 'computed to its colour'],
	[
		/[;{](?:scale|translate|rotate)\s*:[^;}]*;/g,
		'individual transform properties (Chrome 104)',
		'ignored — the declaration is dropped'
	],
	[
		/[;{]gap\s*:[^;}]*;/g,
		'gap (flex: Chrome 84; grid: Chrome 57 — present)',
		'check — no spacing in flex containers'
	],
	[/:is\(/g, ':is() (Chrome 88)', 'check — the whole selector is dropped'],
	[/:where\(/g, ':where() (Chrome 88)', 'check — the whole selector is dropped'],
	[/:has\(/g, ':has() (Chrome 105)', 'check — the whole selector is dropped'],
	[/:focus-visible/g, ':focus-visible (Chrome 86)', 'check — the TV focus ring would not appear'],
	[/@container\b/g, 'container queries (Chrome 105)', 'check — the block is dropped'],
	[
		/\b(?:inline-size|block-size|padding-inline|margin-inline|inset-inline|inset-block)\b/g,
		'logical properties (Chrome 87)',
		'ignored — the declaration is dropped'
	],
	[/text-wrap\s*:\s*(?:balance|pretty)/g, 'text-wrap: balance/pretty (Chrome 114)', 'ignored'],
	[/backdrop-filter\s*:\s*(?!none)/g, 'backdrop-filter (Chrome 76)', 'ignored'],
	[/@layer\b/g, 'cascade layers (Chrome 99)', 'ignored']
];

function walk(dir) {
	const files = [];
	for (const entry of readdirSync(dir)) {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) files.push(...walk(path));
		else files.push(path);
	}
	return files;
}

function scanScripts(files) {
	const unparsed = [];
	const apis = new Map();

	for (const file of files) {
		const source = readFileSync(file, 'utf8');

		try {
			acorn.parse(source, { ecmaVersion: ECMA_VERSION, sourceType: 'module' });
		} catch (error) {
			const { line = 0, column = 0 } = error.loc ?? {};
			const text = source.split('\n')[line - 1] ?? '';
			unparsed.push(
				`${file}:${line}  …${text.slice(column - 30 < 0 ? 0 : column - 30, column + 40)}…`
			);
		}

		for (const [pattern, label] of MODERN_APIS) {
			const count = (source.match(pattern) ?? []).length;
			if (count) apis.set(label, (apis.get(label) ?? 0) + count);
		}
	}

	return { unparsed, apis };
}

function scanStylesheets(files) {
	const found = new Map();

	for (const file of files) {
		const source = readFileSync(file, 'utf8');
		for (const [pattern, label, effect] of MODERN_CSS) {
			const count = (source.match(pattern) ?? []).length;
			if (count) found.set(label, { effect, count: (found.get(label)?.count ?? 0) + count });
		}
	}

	return found;
}

const target = process.argv[2] ?? 'build-tizen';
const files = walk(target);
const scripts = files.filter((file) => extname(file) === '.js');
const stylesheets = files.filter((file) => extname(file) === '.css');

const { unparsed, apis } = scanScripts(scripts);
const css = scanStylesheets(stylesheets);

console.log(`${target}: ${scripts.length} scripts, ${stylesheets.length} stylesheets\n`);

console.log('Scripts — syntax Chromium 69 parses:');
if (unparsed.length === 0) {
	console.log('  ok, every file');
} else {
	console.log(`  ${unparsed.length} file(s) Chromium 69 cannot parse:`);
	for (const line of unparsed.slice(0, 10)) console.log(`  ${line}`);
	if (unparsed.length > 10) console.log(`  … and ${unparsed.length - 10} more`);
}

console.log('\nScripts — APIs Chromium 69 does not have:');
// The ones `scripts/tizenPolyfills.mjs` defines are marked: the TV has them too.
const POLYFILLED = [
	'Object.fromEntries',
	'Object.hasOwn',
	'Promise.allSettled',
	'queueMicrotask',
	'structuredClone',
	'String.prototype.replaceAll',
	'Array.prototype.at',
	'AbortSignal.timeout'
];
const missing = [...apis].filter(([label]) => !label.includes('— present'));
if (missing.length === 0) {
	console.log('  none');
} else {
	for (const [label, count] of missing.sort((a, b) => b[1] - a[1])) {
		const polyfilled = POLYFILLED.some((name) => label.startsWith(name));
		console.log(
			`  ${String(count).padStart(5)}  ${label}${polyfilled ? ' — defined by the polyfills' : ''}`
		);
	}
}

const present = [...apis].filter(([label]) => label.includes('— present'));
if (present.length) {
	console.log('\n  APIs it does have:');
	for (const [label, count] of present.sort((a, b) => b[1] - a[1])) {
		console.log(`  ${String(count).padStart(5)}  ${label}`);
	}
}

console.log('\nStylesheets — features newer than Chromium 69:');
if (css.size === 0) console.log('  none');
for (const [label, { effect, count }] of [...css].sort((a, b) => b[1].count - a[1].count)) {
	console.log(`  ${effect.padEnd(42)} ${String(count).padStart(5)}  ${label}`);
}

const failing =
	unparsed.length > 0 || [...css.values()].some(({ effect }) => effect.startsWith('check'));
console.log(
	failing
		? `\nStill to check: ${unparsed.length} script(s) and the stylesheet rows marked "check".`
		: '\nNothing left that stops Chromium 69 from running this.'
);
process.exitCode = failing ? 1 : 0;
