import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';

import { POLYFILL_SOURCE } from '../scripts/tizenPolyfills.mjs';

// A context with the methods Chromium 69 lacks taken away, then the polyfills run.
function chromium69() {
	const context = vm.createContext({});
	vm.runInContext(
		`var globalThis = this;
		delete Array.prototype.findLast; delete Array.prototype.findLastIndex;
		delete Array.prototype.toSorted; delete Array.prototype.toReversed;
		delete Array.prototype.with; delete Promise.withResolvers;
		delete String.prototype.matchAll; delete URL;`,
		context
	);
	vm.runInContext(
		`var AbortSignal = function () {}; var AbortController = function () {};
		var URL = function (value) { if (value === "bad") throw new TypeError("x"); };`,
		context
	);
	vm.runInContext(POLYFILL_SOURCE, context);
	return (code: string) => vm.runInContext(code, context);
}

test('the polyfills define what Chromium 69 lacks', () => {
	const run = chromium69();
	assert.equal(run('[1, 2, 3, 4].findLast(function (n) { return n % 2 === 1; })'), 3);
	assert.equal(run('[1, 2, 3, 4].findLastIndex(function (n) { return n > 5; })'), -1);
	assert.equal(run('[3, 1, 2].toSorted().join()'), '1,2,3');
	assert.equal(run('var a = [1, 2]; a.toReversed(); a.join()'), '1,2');
	assert.equal(run('[1, 2, 3].with(-1, 9).join()'), '1,2,9');
	assert.equal(
		run('var r = Promise.withResolvers(); typeof r.resolve + typeof r.promise'),
		'functionobject'
	);
	assert.equal(run('Array.from("a1b2".matchAll(/\\d/g)).length'), 2);
	assert.throws(() =>
		run('AbortSignal.prototype.throwIfAborted.call({ aborted: true, reason: new Error("r") })')
	);
	assert.equal(run('AbortSignal.prototype.throwIfAborted.call({ aborted: false })'), undefined);
	assert.equal(run('URL.canParse("bad")'), false);
	assert.equal(run('URL.canParse("ok")'), true);
});
