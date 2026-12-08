import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';

import { GLOBAL_THIS_SHIM, helpersScript } from '../scripts/tizenBundle.mjs';

test('the helpers script defines globalThis where the engine has none (Chromium 69)', () => {
	// A Chromium 69 page: `globalThis` is not defined, `window` is the global object.
	const context = vm.createContext({});
	vm.runInContext('delete globalThis.globalThis; var window = this;', context);
	assert.equal(vm.runInContext("typeof globalThis", context), 'undefined');

	vm.runInContext(helpersScript([]), context);

	assert.equal(vm.runInContext('globalThis === window', context), true);
	assert.equal(vm.runInContext('typeof babelHelpers', context), 'object');
});

test('the shim leaves an existing globalThis alone', () => {
	const context = vm.createContext({});
	vm.runInContext(GLOBAL_THIS_SHIM, context);

	assert.equal(vm.runInContext('globalThis', context), vm.runInContext('this', context));
});
