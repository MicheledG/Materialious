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
// async helpers) and every stylesheet again for what the rewrites left.
//
// `:has()` (Chrome 105), flex `gap` (Chrome 84), logical properties (Chrome 87) and
// `aspect-ratio` (Chrome 88) have no equivalent in 69 and are left as they are; the
// scanner, scripts/tizenCompatibility.mjs, lists where they are used.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { transform as transformCss } from 'lightningcss';

function walk(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
	);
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

function lowerDeclarations(stylesheet) {
	const edges = stylesheet.replace(/(\{|;)\s*inset\s*:\s*([^;{}]*)/g, (_match, start, value) => {
		// As in CSS: top, right, bottom and left repeat from the first and second.
		const [top, right = top, bottom = top, left = right] = items(value);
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

function lowerSelectors(stylesheet) {
	return stylesheet.replace(/([^{}]+)(\{)/g, (_match, prelude, brace) => {
		// Only the selector part of the prelude: a rule that follows a closing brace
		// carries the whitespace before it, and an at-rule has no selector at all.
		const selector = prelude.replace(/^[\s\S]*[}\n]/, '').trimStart();
		if (prelude.trimStart().startsWith('@') || !/:(is|where)\(/.test(selector)) {
			return `${prelude}${brace}`;
		}

		const head = prelude.slice(0, prelude.length - selector.length);
		return `${head}${simplifySelectors(selector)}${brace}`;
	});
}

export function lowerStyles(stylesheet) {
	const simple = lowerSelectors(stylesheet).replace(/:focus-visible/g, ':focus');

	// No Lightning CSS target here: it would answer `:not(:is(…))` with
	// `:not(:-webkit-any(…))`, an alias Chromium 69 never had.
	return lowerColorMix(lowerDeclarations(simple));
}

export async function lowerSite(site) {
	const { transformSync } = await import('rolldown/utils');
	const files = walk(site);

	const scripts = files.filter((file) => file.endsWith('.js'));
	for (const file of scripts) {
		const { code } = transformSync(file, readFileSync(file, 'utf8'), { target: 'es2017' });
		writeFileSync(file, code);
	}

	const stylesheets = files.filter((file) => file.endsWith('.css'));
	for (const file of stylesheets) {
		writeFileSync(file, lowerStyles(readFileSync(file, 'utf8')));
	}

	return { scripts: scripts.length, stylesheets: stylesheets.length };
}
