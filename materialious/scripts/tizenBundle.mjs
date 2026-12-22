// Stylesheet and script lowering for `npm run build:tizen` (docs/FORK.md, "Tizen TV").
//
// The Tizen build's stylesheets are Vite's, in their modern form; this turns them
// into what Chromium 69 lays out:
//
//   - `inset` becomes top/right/bottom/left;
//   - `clamp(a, b, c)` becomes `calc(min(max(b, a), c))`. `min()` and `max()` stay:
//     Chromium 69 reads neither, so it drops that one declaration and the element
//     keeps the value of the rule before it, which is the usual fallback;
//   - `color-mix()` of plain colours is computed to the colour it makes;
//   - `:is()` and `:where()` (Chrome 88) resolve to one of their items: the most
//     specific, since a selector list counts as its most specific member, or the
//     first for `:where()`, which counts for nothing. `:not(:is(a, b))` becomes
//     `:not(a):not(b)` instead, which is the same rule;
//   - `:focus-visible` (Chrome 86) becomes `:focus`: a TV has no mouse, so every
//     focus there is a keyboard focus.
//
// Then it lowers every script to the ES2017 grammar (object spread, optional catch,
// async helpers) and every stylesheet again for what the rewrites left. The
// lowering replaces that syntax with calls to helpers; they are written once into
// `helpersScript`, which the build's index.html loads before the app.
//
// `:has()` (Chrome 105), flex `gap` (Chrome 84), logical properties (Chrome 87) and
// `aspect-ratio` (Chrome 88) have no equivalent in 69 and are left as they are; the
// scanner, scripts/tizenCompatibility.mjs, lists where they are used.
import {
	copyFileSync,
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { transform as transformCss } from 'lightningcss';

// The runtime helpers lowered scripts call, e.g. `['objectSpread2','defineProperty']`.
// The ES2017 lowering replaces syntax Chromium 69 has no grammar for — object
// spread, class fields, async generators — with calls to them. In its default mode
// those are imports from `@oxc-project/runtime`, which this package does not
// have; in its `External` mode they are `babelHelpers.<name>`, which the helpers
// script defines once.
function usedHelpers(sources) {
	const used = new Set();
	for (const source of sources) {
		for (const match of source.matchAll(/\bbabelHelpers\.(\w+)/g)) used.add(match[1]);
	}
	return [...used].sort();
}

function walk(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
	);
}

// What the Tizen site must not carry, whatever a build left in `static/`:
// the Android on-device Node.js sources and their bundle (`npm run build` copies
// static/ into the site). They run in the app's Node runtime, never in a
// WebView, and lowering a 7 MB minified bundle makes Rolldown panic.
const NOT_TIZEN = /^nodejsAndroid([\\/]|$)/;

/** Whether `path`, relative to the site's root, is code the Tizen lowering applies to. */
export function isTizenFile(path) {
	return !NOT_TIZEN.test(path.replace(/^[\\/]+/, ''));
}
/**
 * The site's files the lowering applies to. `build-tizen` is the site itself,
 * so a path relative to it starts with the entry's name.
 */
function siteFiles(site) {
	return walk(site).filter((file) => isTizenFile(file.slice(site.length)));
}

// The helpers the lowering calls. Each is the Babel runtime's own version
// (`@babel/runtime`), which is what `@oxc-project/runtime` — the package OXC's
// default mode imports, absent here — ships.
const HELPERS = {
	awaitAsyncGenerator: `function _awaitAsyncGenerator(value) {
	return new AsyncGeneratorAwait(value);
}`,
	asyncGeneratorDelegate: `function _asyncGeneratorDelegate(inner) {
	var iter = {}, waiting = false;
	function pump(key, value) {
		waiting = true;
		return {
			done: false,
			value: new AsyncGeneratorAwait(new Promise(function (resolve) { resolve(inner[key](value)); }))
		};
	}
	iter[typeof Symbol === 'function' ? Symbol.iterator : '@@iterator'] = function () { return this; };
	iter.next = function (value) {
		if (waiting) { waiting = false; return value; }
		return pump('next', value);
	};
	if (typeof inner.throw === 'function') {
		iter.throw = function (value) {
			if (waiting) { waiting = false; throw value; }
			return pump('throw', value);
		};
	}
	if (typeof inner.return === 'function') {
		iter.return = function (value) {
			if (waiting) { waiting = false; return value; }
			return pump('return', value);
		};
	}
	return iter;
}`,
	asyncIterator: `function _asyncIterator(iterable) {
	var method, async, sync, retry = 2;
	while (retry--) {
		if (method = iterable[typeof Symbol === 'function' ? Symbol.asyncIterator : '@@asyncIterator']) {
			async = method.call(iterable);
			sync = async.next;
		} else if (method = iterable[typeof Symbol === 'function' ? Symbol.iterator : '@@iterator']) {
			async = method.call(iterable);
			if (!sync) sync = async.next;
		}
		if (sync) {
			return {
				next: function (value) { return sync.call(async, value); },
				throw: function (value) { return async.throw(value); },
				return: function (value) {
					return typeof async.return === 'function' ? async.return(value) : { done: true, value: value };
				}
			};
		}
	}
	return { next: function () { return { done: true, value: undefined }; }, throw: noop, return: noop };
}`,
	assertClassBrand: `function _assertClassBrand(brand, receiver, value) {
	if (typeof brand === 'function' ? brand === receiver : brand.has(receiver)) {
		return arguments.length < 3 ? receiver : value;
	}
	throw new TypeError('Private element is not present on this object');
}`,
	classPrivateFieldGet2: `function _classPrivateFieldGet(privateMap, receiver) {
	if (!privateMap.has(receiver)) throw new TypeError('attempted to get private field on non-instance');
	return privateMap.get(receiver);
}`,
	classPrivateFieldInitSpec: `function _classPrivateFieldInit(receiver, privateMap, value) {
	privateMap.set(receiver, value);
}`,
	classPrivateFieldSet2: `function _classPrivateFieldSet(privateMap, receiver, value) {
	if (!privateMap.has(receiver)) throw new TypeError('attempted to set private field on non-instance');
	privateMap.set(receiver, value);
	return value;
}`,
	classPrivateMethodInitSpec: `function _classPrivateMethodInit(receiver, privateSet) {
	privateSet.add(receiver);
}`,
	defineProperty: `function _defineProperty(object, key, value) {
	if (key in object) {
		Object.defineProperty(object, key, { value: value, enumerable: true, configurable: true, writable: true });
	} else {
		object[key] = value;
	}
	return object;
}`,
	objectSpread2: `function _objectSpread() {
	// Spreading is a copy of own enumerable properties: the same as Object.assign.
	return Object.assign.apply(Object, arguments);
}`,
	objectWithoutProperties: `function _objectWithoutProperties(object, excluded) {
	if (object == null) return {};
	var target = {};
	for (var key in object) {
		if (excluded.indexOf(key) >= 0) continue;
		if (!Object.prototype.hasOwnProperty.call(object, key)) continue;
		target[key] = object[key];
	}
	return target;
}`,
	wrapAsyncGenerator: `function _wrapAsyncGenerator(fn) {
	return function () {
		return new AsyncGenerator(fn.apply(this, arguments));
	};
}`,
	superPropGet: `function _superPropGet(object, property, receiver) {
	// The property is looked up from the object upwards, and read off the receiver.
	var target = receiver;
	if (object) {
		for (var lookup = object; lookup; lookup = Object.getPrototypeOf(lookup)) {
			var descriptor = Object.getOwnPropertyDescriptor(lookup, property);
			if (!descriptor || descriptor.get) {
				target = lookup;
				break;
			}
		}
	}
	var getter = Object.getOwnPropertyDescriptor(target, property);
	return getter && getter.get ? getter.get.call(receiver) : undefined;
}`
};

// Chromium 69 has no `globalThis` (Chrome 71) or `AggregateError` (Chrome 85), and
// the app, its polyfills and its libraries name them while their modules evaluate
// (a serializer lists every error class): without them the first of those throws
// and the page stays black. A classic script defines both before any module.
export const GLOBAL_THIS_SHIM = [
	"var __g = typeof self !== 'undefined' ? self : window;",
	"if (typeof globalThis === 'undefined') __g.globalThis = __g;",
	"if (typeof AggregateError === 'undefined') {",
	'\t__g.AggregateError = function AggregateError(errors, message) {',
	'\t\tvar error = new Error(message);',
	"\t\terror.name = 'AggregateError';",
	'\t\terror.errors = Array.from(errors);',
	'\t\treturn error;',
	'\t};',
	'}',
	''
].join('\n');

/** The site's helpers module, defining only the helpers `names` asks for. */
export function helpersScript(names) {
	const unknown = names.filter((name) => !HELPERS[name]);
	if (unknown.length > 0) throw new Error(`No helper is written for: ${unknown.join(', ')}`);

	return `// Written by scripts/tizenBundle.mjs: the helpers the lowered scripts call.
${GLOBAL_THIS_SHIM}var babelHelpers = globalThis.babelHelpers = globalThis.babelHelpers || {};
function noop() {}
// What an async generator function lowers to is a sync generator that yields
// an AsyncGeneratorAwait where the source awaited and the value where it
// yielded; AsyncGenerator runs it as the async generator it stands for.
function AsyncGeneratorAwait(value) { this.value = value; }
function AsyncGenerator(inner) {
	this.inner = inner;
	this.queue = [];
	this.running = false;
}
AsyncGenerator.prototype.next = function (value) { return this.enqueue('next', value); };
AsyncGenerator.prototype.throw = function (value) { return this.enqueue('throw', value); };
AsyncGenerator.prototype.return = function (value) { return this.enqueue('return', value); };
if (typeof Symbol === 'function' && Symbol.asyncIterator) {
	AsyncGenerator.prototype[Symbol.asyncIterator] = function () { return this; };
}
AsyncGenerator.prototype.enqueue = function (key, value) {
	var self = this;
	return new Promise(function (resolve, reject) {
		self.queue.push({ key: key, value: value, resolve: resolve, reject: reject });
		if (!self.running) self.drain();
	});
};
AsyncGenerator.prototype.drain = function () {
	var self = this;
	var request = this.queue[0];
	if (!request) return;
	this.running = true;
	function finish(ok, value, done) {
		self.queue.shift();
		self.running = false;
		if (ok) request.resolve({ value: value, done: done });
		else request.reject(value);
		self.drain();
	}
	function run(key, value) {
		var result;
		try {
			if (key !== 'next' && typeof self.inner[key] !== 'function') {
				if (key === 'return') result = { done: true, value: value };
				else throw value;
			} else {
				result = self.inner[key](value);
			}
		} catch (error) {
			return finish(false, error);
		}
		if (result.value instanceof AsyncGeneratorAwait) {
			Promise.resolve(result.value.value).then(
				function (resolved) { run('next', resolved); },
				function (error) { run('throw', error); }
			);
		} else if (result.done) {
			Promise.resolve(result.value).then(
				function (resolved) { finish(true, resolved, true); },
				function (error) { finish(false, error); }
			);
		} else {
			Promise.resolve(result.value).then(
				function (resolved) { finish(true, resolved, false); },
				function (error) { run('throw', error); }
			);
		}
	}
	run(request.key, request.value);
};
${names.map((name) => `babelHelpers.${name} = ${HELPERS[name]};`).join('\n')}
`;
}

/**
 * A document of the Tizen build as it is kept: the same page with its asset
 * references relative.
 *
 * SvelteKit writes a prerendered page with absolute asset paths whatever
 * `paths.relative` says. From file:// there is no site root, so every
 * `/_app/...` and `/logo.svg` in the page is rewritten relative to it. The page
 * has no `<base>` and resolves its own base against the document
 * (`new URL('.', location)`), so nothing else depends on the pathname.
 */
export function relativeDocument(html) {
	return html
		.replace(/(\s(?:href|src)=")\/(?=[^\s])/g, '$1./')
		.replace(/(\bimport\(")\/(?=[^\s"])/g, '$1./');
}

// The index of the `)` that closes the `(` at `open` (or -1).
function closeOf(text, open) {
	let depth = 0;
	for (let at = open; at < text.length; at += 1) {
		if (text[at] === '(') depth += 1;
		else if (text[at] === ')') {
			depth -= 1;
			if (depth === 0) return at;
		}
	}
	return -1;
}

// The comma-separated items of a list, split outside parentheses and brackets.
function items(list) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let at = 0; at < list.length; at += 1) {
		const char = list[at];
		if (char === '(' || char === '[') depth += 1;
		else if (char === ')' || char === ']') depth -= 1;
		else if (char === ',' && depth === 0) {
			parts.push(list.slice(start, at).trim());
			start = at + 1;
		}
	}
	parts.push(list.slice(start).trim());
	return parts;
}

// The space-separated values of a shorthand, not splitting inside parentheses.
function values(value) {
	const parts = [];
	let depth = 0;
	let current = '';
	for (const char of value.trim()) {
		if (char === '(') depth += 1;
		else if (char === ')') depth -= 1;
		if (/\s/.test(char) && depth === 0) {
			if (current) parts.push(current);
			current = '';
		} else {
			current += char;
		}
	}
	if (current) parts.push(current);
	return parts;
}

// How many ids, classes (with attributes and pseudo-classes) and type selectors.
function specificity(selector) {
	const ids = (selector.match(/#[\w-]+/g) ?? []).length;
	const classes = (selector.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+(?!\()/g) ?? []).length;
	const types = (
		selector
			.replace(/::?[\w-]+(\([^()]*\))?|\.[\w-]+|#[\w-]+|\[[^\]]*\]/g, ' ')
			.match(/\b[a-z][\w-]*/gi) ?? []
	).length;
	return ids * 10000 + classes * 100 + types;
}

// Replace every `:is()`/`:where()` in a selector, innermost first.
function simplifySelectors(selector) {
	let result = selector;
	for (let guard = 0; guard < 100; guard += 1) {
		const match = /:(is|where)\(/.exec(result);
		if (!match) break;

		const open = match.index + match[0].length - 1;
		const close = closeOf(result, open);
		if (close === -1) break;

		const candidates = items(simplifySelectors(result.slice(open + 1, close)));
		const before = result.slice(0, match.index);

		if (/:not\($/.test(before) && candidates.length > 1) {
			const negated = candidates.map((item) => `:not(${item})`).join('');
			const resume = result[close + 1] === ')' ? close + 2 : close + 1;
			result = `${before.slice(0, 0 - ':not('.length)}${negated}${result.slice(resume)}`;
			continue;
		}

		const kept =
			match[1] === 'where'
				? candidates[0]
				: (candidates.find(
						(item) => specificity(item) === Math.max(...candidates.map(specificity))
					) ?? candidates[0]);

		result = `${before}${kept}${result.slice(close + 1)}`;
	}
	return result;
}

// `clamp(a, b, c)` as an expression Chromium 69 can evaluate.
function replaceClamp(value) {
	let result = value;
	for (let guard = 0; guard < 20; guard += 1) {
		const start = result.indexOf('clamp(');
		if (start === -1) break;

		const close = closeOf(result, start + 'clamp('.length - 1);
		if (close === -1) break;

		const [low, preferred, high] = items(result.slice(start + 'clamp('.length, close));
		const rewrite = high ? `calc(min(max(${preferred}, ${low}), ${high}))` : preferred;
		result = `${result.slice(0, start)}${rewrite}${result.slice(close + 1)}`;
	}
	return result;
}

// Logical properties (Chrome 87 for most) as the physical ones of a left-to-right
// page, which the TV app is: its interface language is English. A one-value
// property keeps its value; a two-value shorthand (`margin-inline: a b`) is split.
const LOGICAL_LONGHANDS = {
	'inline-size': 'width',
	'block-size': 'height',
	'min-inline-size': 'min-width',
	'max-inline-size': 'max-width',
	'min-block-size': 'min-height',
	'max-block-size': 'max-height',
	'inset-inline-start': 'left',
	'inset-inline-end': 'right',
	'inset-block-start': 'top',
	'inset-block-end': 'bottom',
	'border-start-start-radius': 'border-top-left-radius',
	'border-start-end-radius': 'border-top-right-radius',
	'border-end-start-radius': 'border-bottom-left-radius',
	'border-end-end-radius': 'border-bottom-right-radius'
};
for (const box of ['margin', 'padding']) {
	LOGICAL_LONGHANDS[`${box}-inline-start`] = `${box}-left`;
	LOGICAL_LONGHANDS[`${box}-inline-end`] = `${box}-right`;
	LOGICAL_LONGHANDS[`${box}-block-start`] = `${box}-top`;
	LOGICAL_LONGHANDS[`${box}-block-end`] = `${box}-bottom`;
}
for (const [logical, physical] of [
	['inline-start', 'left'],
	['inline-end', 'right'],
	['block-start', 'top'],
	['block-end', 'bottom']
]) {
	for (const suffix of ['', '-width', '-style', '-color']) {
		LOGICAL_LONGHANDS[`border-${logical}${suffix}`] = `border-${physical}${suffix}`;
	}
}

// Shorthands over two sides: the property each side is, first then second.
const LOGICAL_PAIRS = {
	'margin-inline': ['margin-left', 'margin-right'],
	'margin-block': ['margin-top', 'margin-bottom'],
	'padding-inline': ['padding-left', 'padding-right'],
	'padding-block': ['padding-top', 'padding-bottom'],
	'inset-inline': ['left', 'right'],
	'inset-block': ['top', 'bottom']
};

export function lowerLogicalProperties(stylesheet) {
	const names = [...Object.keys(LOGICAL_LONGHANDS), ...Object.keys(LOGICAL_PAIRS)]
		.sort((a, b) => b.length - a.length)
		.join('|');
	const declaration = new RegExp(`(^|[{;])(\\s*)(${names})(\\s*:\\s*)([^;{}]*)`, 'g');

	return stylesheet.replace(declaration, (_match, start, space, name, colon, value) => {
		const pair = LOGICAL_PAIRS[name];
		if (!pair) return `${start}${space}${LOGICAL_LONGHANDS[name]}${colon}${value}`;

		const important = /\s*!important\s*$/.test(value) ? ' !important' : '';
		const [first, second = first] = values(value.replace(/\s*!important\s*$/, ''));
		return `${start}${space}${pair[0]}:${first}${important};${pair[1]}:${second}${important}`;
	});
}

function lowerDeclarations(stylesheet) {
	const edges = stylesheet.replace(/(\{|;)\s*inset\s*:\s*([^;{}]*)/g, (_match, start, value) => {
		// As in CSS: top, right, bottom and left repeat from the first and second.
		const [top, right = top, bottom = top, left = right] = values(value);
		return `${start}top:${top};right:${right};bottom:${bottom};left:${left}`;
	});

	return edges.replace(/clamp\([^()]*\)/g, (clamp) => replaceClamp(clamp));
}

// `color-mix()` with plain colours is computed to the colour it makes. One mixing a
// custom property (`var(--primary)`) cannot be computed at build time, because the
// theme sets the variable at run time; Chromium 69 drops that declaration, so the
// element keeps the colour of the rule before it.
function lowerColorMix(stylesheet) {
	const declarations = new Set();
	for (const match of stylesheet.matchAll(/([\w-]+)\s*:\s*([^;{}]*color-mix\([^;{}]*)/g)) {
		if (!match[2].includes('var(')) declarations.add(`${match[1]}: ${match[2].trim()}`);
	}
	if (declarations.size === 0) return stylesheet;

	const probe = [...declarations].map((declaration) => `.x{${declaration}}`).join('');
	const lowered = transformCss({
		filename: 'color-mix.css',
		code: Buffer.from(probe),
		minify: false,
		warnings: 'silent'
	}).code.toString();

	const resolved = new Map();
	for (const block of lowered.matchAll(/\.x\s*\{([^}]*)\}/g)) {
		for (const declaration of block[1].split(';')) {
			const at = declaration.indexOf(':');
			if (at === -1) continue;
			const value = declaration.slice(at + 1).trim();
			if (value && !value.includes('color-mix(')) {
				resolved.set(declaration.slice(0, at).trim(), value);
			}
		}
	}

	return stylesheet.replace(/([\w-]+)\s*:\s*([^;{}]*color-mix\([^;{}]*)/g, (match, name, value) =>
		!value.includes('var(') && resolved.has(name) ? `${name}: ${resolved.get(name)}` : match
	);
}

// A selector with `:is()`/`:where()` as the list of selectors it stands for
// (`:is(.m, .l):not(.s)` is `.m:not(.s), .l:not(.s)`), so no item of the list is lost.
// `:not(:is(a, b))` becomes `:not(a):not(b)`. A selector that would expand into a
// very long list is left to simplifySelectors, which keeps one item.
const EXPANSION_LIMIT = 32;

// `before` + `candidate` + `after` as one selector. A candidate that names an element
// (`button`) goes at the start of the compound it joins (`.circle:is(button)` is
// `button.circle`): glued on after `.circle` it would be the class `.circlebutton`.
function joinCompound(before, candidate, after) {
	const tag = /^(?:[a-zA-Z][\w-]*|\*)/.exec(candidate)?.[0];
	const start = before.search(/[^\s>+~,(]*$/);
	if (!tag || start === before.length || /^(?:[a-zA-Z*])/.test(before.slice(start))) {
		return `${before}${candidate}${after}`;
	}
	return `${before.slice(0, start)}${tag}${before.slice(start)}${candidate.slice(tag.length)}${after}`;
}

function expandSelector(item) {
	const match = /:(is|where)\(/.exec(item);
	if (!match) return [item];

	const open = match.index + match[0].length - 1;
	const close = closeOf(item, open);
	if (close === -1) return [item];

	const before = item.slice(0, match.index);
	const after = item.slice(close + 1);
	const candidates = items(item.slice(open + 1, close));

	if (/:not\($/.test(before) && candidates.length > 1) {
		const negated = candidates.map((candidate) => `:not(${candidate})`).join('');
		return expandSelector(
			`${before.slice(0, 0 - ':not('.length)}${negated}${after.startsWith(')') ? after.slice(1) : after}`
		);
	}
	return candidates.flatMap((candidate) => expandSelector(joinCompound(before, candidate, after)));
}

function expandSelectors(selector) {
	const expanded = items(selector).flatMap(expandSelector);
	return expanded.length > EXPANSION_LIMIT ? undefined : expanded;
}

function lowerSelectors(stylesheet) {
	return stylesheet.replace(/([^{}]+)(\{)/g, (_match, prelude, brace) => {
		// Only the selector part of the prelude: a rule that follows a closing brace
		// carries the whitespace before it, and an at-rule has no selector at all.
		const selector = prelude.replace(/^[\s\S]*[}\n]/, '').trimStart();
		if (prelude.trimStart().startsWith('@') || !/:(is|where)\(/.test(selector)) {
			return `${prelude}${brace}`;
		}

		const head = prelude.slice(0, prelude.length - selector.length);
		const expanded = expandSelectors(selector);
		return `${head}${expanded ? expanded.join(',') : simplifySelectors(selector)}${brace}`;
	});
}

// The class the Tizen build's runtime puts on every parent of a `<main>`
// (src/lib/tizen/hasMain.ts): beer.css lays the page out on `:has(>main)`.
const HAS_MAIN_CLASS = 'tz-has-main';

// `:not(a, b)` (Chrome 88) as `:not(a):not(b)`, `:has(>main)` as the class a script
// sets, and a selector holding any other `:has()` left out of its list. A selector
// list with one selector Chromium 69 cannot read is dropped whole, so what it reads
// must be kept apart from what it cannot.
export function lowerSelectorLists(stylesheet) {
	return stylesheet.replace(/([^{}]+)(\{)/g, (_match, prelude, brace) => {
		const trimmed = prelude.trimStart();
		if (trimmed.startsWith('@') || !/:(has|not)\(/.test(prelude)) return `${prelude}${brace}`;

		const kept = [];
		for (const selector of items(prelude)) {
			let lowered = selector.replace(/:has\(\s*>\s*main\s*\)/g, `.${HAS_MAIN_CLASS}`);
			lowered = lowerNotLists(lowered);
			if (!lowered.includes(':has(')) kept.push(lowered);
		}
		return `${kept.length ? kept.join(',') : '.tz-unsupported'}${brace}`;
	});
}

function lowerNotLists(selector) {
	let result = selector;
	for (let from = 0; from < result.length;) {
		const at = result.indexOf(':not(', from);
		if (at === -1) break;
		const open = at + ':not('.length - 1;
		const close = closeOf(result, open);
		if (close === -1) break;

		const inner = items(lowerNotLists(result.slice(open + 1, close)));
		const negated = inner.map((item) => `:not(${item})`).join('');
		result = `${result.slice(0, at)}${negated}${result.slice(close + 1)}`;
		from = at + negated.length;
	}
	return result;
}

// Media queries written as ranges (`(width<=600px)`, `(600px<=width<=900px)`, Chrome
// 104) as the `min-`/`max-` features Chromium 69 reads. Unrewritten, every one is a
// query that never matches, so the phone layout and the desktop layout both go
// missing. A strict bound steps 0.02px, as the specification's own fallback does.
function mediaBound(op, feature, value) {
	const number = /^(-?[\d.]+)(px|em|rem)?$/.exec(value);
	if (!number) return undefined;
	const step = number[2] === 'px' || !number[2] ? 0.02 : 0.001;
	const exact = Number(number[1]);
	const bound = (limit, delta) =>
		`(${limit}-${feature}:${Number((exact + delta).toFixed(4))}${number[2] ?? ''})`;
	if (op === '<=') return bound('max', 0);
	if (op === '>=') return bound('min', 0);
	if (op === '<') return bound('max', -step);
	if (op === '>') return bound('min', step);
	return `(${feature}:${value})`;
}

export function lowerMediaRanges(stylesheet) {
	const flip = { '<': '>', '>': '<', '<=': '>=', '>=': '<=', '=': '=' };
	return stylesheet.replace(/@media([^{]*)\{/g, (_whole, query) => {
		const lowered = query.replace(/\(([^()]*[<>=][^()]*)\)/g, (whole, inner) => {
			const parts = inner.split(/\s*(<=|>=|<|>|=)\s*/);
			const isFeature = (text) => /^(width|height)$/.test(text.trim());
			if (parts.length === 3) {
				const [left, op, right] = parts;
				if (isFeature(left)) return mediaBound(op, left.trim(), right.trim()) ?? whole;
				if (isFeature(right)) return mediaBound(flip[op], right.trim(), left.trim()) ?? whole;
				return whole;
			}
			if (parts.length === 5 && isFeature(parts[2])) {
				const low = mediaBound(flip[parts[1]], parts[2].trim(), parts[0].trim());
				const high = mediaBound(parts[3], parts[2].trim(), parts[4].trim());
				return low && high ? `${low} and ${high}` : whole;
			}
			return whole;
		});
		return `@media${lowered}{`;
	});
}

// Inter ships as one variable font, which Chromium 69 lays out with advances more
// than twice too wide (every label reads "H o m e"). The Tizen site carries static
// instances of it instead (tizen/fonts, made at the weights the app uses).
export const INTER_WEIGHTS = [400, 500, 700];

export function lowerFonts(stylesheet) {
	return stylesheet.replace(
		/@font-face\s*\{\s*font-family:\s*Inter;\s*src:\s*url\(([^)]*?)inter\.ttf\)\s*;?\s*\}/g,
		(_whole, directory) =>
			INTER_WEIGHTS.map(
				(weight) =>
					`@font-face{font-family:Inter;font-weight:${weight};src:url(${directory}inter-${weight}.ttf)}`
			).join('')
	);
}

// Flex `gap` (Chrome 84) as margins between the children, which is what packs a
// row of buttons together at Chromium 69. For each rule that sets a gap on what is
// a flex container — it says `display: flex` itself, another rule for the same
// selector does, or it is beer.css's `nav`, `menu` or `.row` — a rule is added
// after it putting the gap's size on every child but the first: on its left in a
// row, on its top in a column. A wrapping container's second line gets none
// between its lines. A grid keeps the `gap` it has, which 69 reads.
const FLEX_BOX = /(^|[\s>+~,])(nav|menu|a\.row|\.row)\b/;

function declarationOf(body, name) {
	const match = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]*)`).exec(body);
	return match?.[1].trim();
}

export function lowerFlexGap(stylesheet) {
	const rules = [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({
		selectors: items(rule[1].replace(/^[\s\S]*[;}]/, '').trim()),
		body: rule[2]
	}));
	const flex = new Set();
	const column = new Set();
	for (const { selectors, body } of rules) {
		const display = declarationOf(body, 'display');
		const direction = declarationOf(body, 'flex-direction');
		for (const selector of selectors) {
			if (display === 'flex' || display === 'inline-flex') flex.add(selector);
			if (direction?.startsWith('column')) column.add(selector);
		}
	}

	return stylesheet.replace(/([^{}]+)\{([^{}]*)\}/g, (rule, prelude, body) => {
		const gap = declarationOf(body, 'gap');
		const columnGap = declarationOf(body, 'column-gap');
		const rowGap = declarationOf(body, 'row-gap');
		if (gap === undefined && columnGap === undefined && rowGap === undefined) return rule;

		const [rows, columns = rows] = gap === undefined ? [] : values(gap);
		const selectors = items(prelude.replace(/^[\s\S]*[;}]/, '').trim()).filter(
			(selector) =>
				!selector.startsWith('@') &&
				(flex.has(selector) ||
					declarationOf(body, 'display')?.endsWith('flex') ||
					FLEX_BOX.test(selector))
		);
		if (selectors.length === 0) return rule;

		const added = [];
		for (const selector of selectors) {
			const inColumn =
				column.has(selector) || declarationOf(body, 'flex-direction')?.startsWith('column');
			const size = inColumn ? (rowGap ?? rows) : (columnGap ?? columns);
			if (!size || size === '0' || size === 'normal') continue;
			const property = inColumn ? 'margin-top' : 'margin-left';
			added.push(`${selector}>*+*{${property}:${size}}`);
		}
		return `${rule}${added.join('')}`;
	});
}

// beer.css draws `progress.circle` from `attr(value type(<number>))` and an
// unprefixed `mask-image`, neither of which Chromium 69 reads: it falls back to the
// full-width bar. A bordered, rotating circle takes its place.
const CIRCLE_PROGRESS = `progress.circle{-webkit-appearance:none;appearance:none;box-sizing:border-box;width:2.5rem;height:2.5rem;background:none;-webkit-mask-image:none;mask-image:none;border:.2rem solid rgba(128,128,128,.35);border-top-color:currentColor;border-radius:50%;animation:tz-spin 1s linear infinite}progress.circle.small{width:1.5rem;height:1.5rem;border-width:.15rem}progress.circle.large{width:3.5rem;height:3.5rem;border-width:.25rem}progress.circle::-webkit-progress-bar,progress.circle::-webkit-progress-value{background:none}@keyframes tz-spin{to{transform:rotate(360deg)}}`;

export function lowerStyles(input) {
	const stylesheet = /progress\.circle/.test(input) ? `${input}\n${CIRCLE_PROGRESS}` : input;
	const simple = lowerSelectorLists(lowerSelectors(stylesheet))
		.replace(/:focus-visible/g, ':focus')
		.replace(/(\d)dvh\b/g, '$1vh');

	// No Lightning CSS target here: it would answer `:not(:is(…))` with
	// `:not(:-webkit-any(…))`, an alias Chromium 69 never had.
	return lowerFlexGap(
		lowerFonts(lowerMediaRanges(lowerColorMix(lowerDeclarations(lowerLogicalProperties(simple)))))
	);
}

export async function lowerSite(site) {
	const { minifySync, transformSync } = await import('rolldown/utils');
	// Not Tizen code: removed from the site, so it neither ships nor is lowered.
	const androidNode = join(site, 'nodejsAndroid');
	if (existsSync(androidNode)) rmSync(androidNode, { recursive: true, force: true });
	const files = siteFiles(site);

	// The static Inter instances replace the variable font the stylesheet names.
	const fonts = new URL('../tizen/fonts/', import.meta.url).pathname;
	for (const weight of INTER_WEIGHTS) {
		copyFileSync(`${fonts}inter-${weight}.ttf`, join(site, `inter-${weight}.ttf`));
	}
	rmSync(join(site, 'inter.ttf'), { force: true });

	const scripts = files.filter((file) => file.endsWith('.js'));
	for (const file of scripts) {
		// `External`: the helpers are read from the global `helpersScript` defines,
		// rather than imported from a package the site would need.
		const { code } = transformSync(file, readFileSync(file, 'utf8'), {
			target: 'es2017',
			helpers: { mode: 'External' }
		});
		// A worker does not load the page's helpers script, so it carries the shim.
		writeFileSync(file, /[\\/]workers[\\/]/.test(file) ? GLOBAL_THIS_SHIM + code : code);
	}

	const helpers = usedHelpers(scripts.map((file) => readFileSync(file, 'utf8')));
	writeFileSync(join(site, 'babel-helpers.js'), helpersScript(helpers));

	// Last, once the helpers have been counted: the set reads and parses the whole script at every
	// start, and the readable one is 8.8 MB. ES2017 keeps newer syntax from coming back.
	for (const file of scripts) {
		const { code, errors } = minifySync(file, readFileSync(file, 'utf8'), {
			module: false,
			compress: { target: 'es2017' },
			mangle: { keepNames: true }
		});
		if (errors.length) throw new Error(`${file} could not be minified: ${errors[0].message}`);
		writeFileSync(file, code);
	}

	const stylesheets = files.filter((file) => file.endsWith('.css'));
	for (const file of stylesheets) {
		writeFileSync(file, lowerStyles(readFileSync(file, 'utf8')));
	}

	return { scripts: scripts.length, stylesheets: stylesheets.length };
}
