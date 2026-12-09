import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';

import {
	GLOBAL_THIS_SHIM,
	helpersScript,
	lowerLogicalProperties,
	lowerFlexGap,
	lowerFonts,
	lowerMediaRanges,
	lowerSelectorLists,
	lowerStyles
} from '../scripts/tizenBundle.mjs';
import { classicDocument, lowerWasm } from '../scripts/tizenClassic.mjs';

test('the helpers script defines globalThis where the engine has none (Chromium 69)', () => {
	// A Chromium 69 page: `globalThis` is not defined, `window` is the global object.
	const context = vm.createContext({});
	vm.runInContext(
		'var window = this; delete this.AggregateError; delete this.globalThis;',
		context
	);
	assert.equal(vm.runInContext('typeof globalThis', context), 'undefined');

	vm.runInContext(helpersScript([]), context);

	assert.equal(vm.runInContext('globalThis === window', context), true);
	assert.equal(vm.runInContext('typeof babelHelpers', context), 'object');
	assert.equal(vm.runInContext("new AggregateError([1], 'm').errors[0]", context), 1);
});

test('assertClassBrand takes a class or a brand set, and returns the value or the receiver', () => {
	const context = vm.createContext({});
	vm.runInContext('var window = this;', context);
	vm.runInContext(helpersScript(['assertClassBrand']), context);
	const run = (code: string) => vm.runInContext(code, context);
	const assertBrand = 'babelHelpers.assertClassBrand';

	assert.equal(run(`class A {}; ${assertBrand}(A, A, 7)`), 7);
	assert.equal(run(`class B {}; ${assertBrand}(B, B) === B`), true);
	assert.equal(run(`var s = new WeakSet(); var o = {}; s.add(o); ${assertBrand}(s, o, 5)`), 5);
	assert.throws(() => run(`${assertBrand}(new WeakSet(), {}, 1)`), { name: 'TypeError' });
});

test('the shim leaves an existing globalThis alone', () => {
	const context = vm.createContext({});
	vm.runInContext('var window = this;', context);
	vm.runInContext(GLOBAL_THIS_SHIM, context);

	assert.equal(vm.runInContext('globalThis', context), vm.runInContext('this', context));
});

test('logical properties become the physical ones of a left-to-right page', () => {
	assert.equal(
		lowerLogicalProperties('.a{margin-inline-start:4px;inline-size:10px;inset-block-end:0}'),
		'.a{margin-left:4px;width:10px;bottom:0}'
	);
	assert.equal(
		lowerLogicalProperties('.a{padding-inline:1rem 2rem;margin-block:3px !important}'),
		'.a{padding-left:1rem;padding-right:2rem;margin-top:3px !important;margin-bottom:3px !important}'
	);
	assert.equal(
		lowerLogicalProperties('.a{border-inline-start-width:2px}'),
		'.a{border-left-width:2px}'
	);
	assert.equal(lowerLogicalProperties('.a{color:red}'), '.a{color:red}');
});

test('inset keeps the values of every side', () => {
	assert.equal(lowerStyles('.a{inset:0 auto}'), '.a{top:0;right:auto;bottom:0;left:auto}');
});

test('media query ranges become min and max features', () => {
	assert.equal(
		lowerMediaRanges('@media only screen and (width<=993px){.a{color:red}}'),
		'@media only screen and (max-width:993px){.a{color:red}}'
	);
	assert.equal(
		lowerMediaRanges('@media screen and (width>=1001px){.a{x:y}}'),
		'@media screen and (min-width:1001px){.a{x:y}}'
	);
	assert.equal(
		lowerMediaRanges('@media only screen and (601px<=width<=992px){.a{x:y}}'),
		'@media only screen and (min-width:601px) and (max-width:992px){.a{x:y}}'
	);
	assert.equal(
		lowerMediaRanges('@media (width<640px){.a{x:y}}'),
		'@media (max-width:639.98px){.a{x:y}}'
	);
	assert.equal(
		lowerMediaRanges('@media (pointer:coarse){.a{x:y}}'),
		'@media (pointer:coarse){.a{x:y}}'
	);
});

test('an :is() list keeps every item it names', () => {
	assert.equal(
		lowerStyles('@media (max-width:600px){:is(.m, .l):not(.s){display:none}}'),
		'@media (max-width:600px){.m:not(.s),.l:not(.s){display:none}}'
	);
	assert.equal(lowerStyles('a:not(:is(.x, .y)){c:d}'), 'a:not(.x):not(.y){c:d}');
	assert.equal(lowerStyles(':where(.a, .b) > i{c:d}'), '.a > i,.b > i{c:d}');
});

test('an element in :is() leads its compound', () => {
	assert.equal(
		lowerStyles(':is(.circle, .square):is(button, .chip){padding:0}'),
		'button.circle,.circle.chip,button.square,.square.chip{padding:0}'
	);
});

test('a flex gap becomes margins between the children', () => {
	assert.equal(
		lowerFlexGap('.row,nav{display:flex;gap:1rem}'),
		'.row,nav{display:flex;gap:1rem}.row>*+*{margin-left:1rem}nav>*+*{margin-left:1rem}'
	);
	assert.equal(
		lowerFlexGap('.a{display:flex;flex-direction:column;gap:.5rem 1rem}'),
		'.a{display:flex;flex-direction:column;gap:.5rem 1rem}.a>*+*{margin-top:.5rem}'
	);
	// A rule that only sets the size reaches the container another rule makes flex.
	assert.equal(
		lowerFlexGap('.b{display:flex}@media (width>1px){.b{gap:2px}}'),
		'.b{display:flex}@media (width>1px){.b{gap:2px}.b>*+*{margin-left:2px}}'
	);
	assert.equal(lowerFlexGap('.grid{display:grid;gap:1rem}'), '.grid{display:grid;gap:1rem}');
	assert.equal(lowerFlexGap('nav{gap:0}'), 'nav{gap:0}');
});

test('the variable Inter becomes static instances', () => {
	assert.equal(
		lowerFonts('@font-face{font-family:Inter;src:url(../../../inter.ttf)}.a{x:y}'),
		'@font-face{font-family:Inter;font-weight:400;src:url(../../../inter-400.ttf)}' +
			'@font-face{font-family:Inter;font-weight:500;src:url(../../../inter-500.ttf)}' +
			'@font-face{font-family:Inter;font-weight:700;src:url(../../../inter-700.ttf)}.a{x:y}'
	);
});

test('the page starts the app from a classic script with its environment', () => {
	const html = `<head><link href="./a.js" rel="modulepreload"></head><body><div style="display: contents">
			<script>
				{
					__sveltekit_x = {
						base: new URL('.', location).pathname.slice(0, -1),
						version: "1",
						env: null
					};

					const element = document.currentScript.parentElement;

					import("./_app/env.js").then(({ env }) => {
						__sveltekit_x.env = env;
					});
				}
			</script>
		</div></body>`;
	const page = classicDocument(html, './_app/app.js', { PUBLIC_A: 'b' });

	assert.doesNotMatch(page, /import\(|modulepreload|type="module"/);
	assert.match(page, /__sveltekit_x = \{[^}]*env: \{"PUBLIC_A":"b"\}/);
	assert.ok(page.indexOf('src="./_app/app.js"') > page.indexOf('__sveltekit_x ='));
});

test('a WebAssembly module with bulk memory instructions is lowered to 1.0', () => {
	// (module (memory 1) (func (export "f") (memory.fill (i32.const 0) (i32.const 1) (i32.const 2))))
	const bulk = Uint8Array.from([
		0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 5, 3, 1, 0, 1, 7, 5, 1, 1, 102, 0,
		0, 10, 13, 1, 11, 0, 65, 0, 65, 1, 65, 2, 252, 11, 0, 11
	]);
	assert.equal(WebAssembly.validate(bulk), true);
	const lowered = lowerWasm(bulk);
	assert.equal(WebAssembly.validate(lowered), true);
	assert.equal(lowered.includes(Buffer.from([252, 11])), false);
});

test('selector lists keep what Chromium 69 reads and drop what it cannot', () => {
	assert.equal(
		lowerSelectorLists(
			'nav.left div:has(>menu)>a:not(.button,.chip),nav.left a:not(.button,.chip){gap:1px}'
		),
		'nav.left a:not(.button):not(.chip){gap:1px}'
	);
	assert.equal(lowerSelectorLists(':has(>main){display:grid}'), '.tz-has-main{display:grid}');
	assert.equal(lowerSelectorLists('a:has(b){x:y}'), '.tz-unsupported{x:y}');
	assert.equal(lowerSelectorLists('@media (a){.b{c:d}}'), '@media (a){.b{c:d}}');
});

test('an async generator lowered for Chromium 69 still awaits, yields, delegates and iterates', async () => {
	const { transformSync } = await import('rolldown/utils');
	const source = `
		async function* inner() { yield 1; yield await Promise.resolve(2); return 'r'; }
		async function* outer() {
			const got = yield* inner();
			yield await Promise.resolve('got ' + got);
			try { yield 4; } finally { globalThis.cleaned = true; }
		}
		globalThis.run = async function () {
			const seen = [];
			for await (const value of outer()) { seen.push(value); if (value === 4) break; }
			const g = outer();
			const first = g.next();
			return { seen, thenable: typeof first.then, cleaned: globalThis.cleaned };
		};
		globalThis.failing = async function () {
			async function* bad() { await Promise.reject(new Error('boom')); }
			try { await bad().next(); } catch (error) { return error.message; }
		};
	`;
	const { code } = transformSync('x.js', source, {
		target: 'es2017',
		helpers: { mode: 'External' }
	});
	const context = vm.createContext({});
	vm.runInContext('var window = this;', context);
	vm.runInContext(
		helpersScript([
			'awaitAsyncGenerator',
			'asyncGeneratorDelegate',
			'asyncIterator',
			'wrapAsyncGenerator'
		]),
		context
	);
	vm.runInContext(code, context);

	const result = await vm.runInContext('run()', context);
	assert.deepEqual(JSON.parse(JSON.stringify(result)), {
		seen: [1, 2, 'got r', 4],
		thenable: 'function',
		cleaned: true
	});
	assert.equal(await vm.runInContext('failing()', context), 'boom');
});

test('a stylesheet with circular progress gets a spinner Chromium 69 can draw', () => {
	const lowered = lowerStyles('progress.circle{inline-size:2.5rem}');
	assert.match(lowered, /animation:tz-spin 1s linear infinite/);
	assert.doesNotMatch(lowerStyles('.a{color:red}'), /tz-spin/);
});
