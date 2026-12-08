import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';

import { GLOBAL_THIS_SHIM, helpersScript } from '../scripts/tizenBundle.mjs';

test('the helpers script defines globalThis where the engine has none (Chromium 69)', () => {
	// A Chromium 69 page: `globalThis` is not defined, `window` is the global object.
	const context = vm.createContext({});
	vm.runInContext('var window = this; delete this.AggregateError; delete this.globalThis;', context);
	assert.equal(vm.runInContext("typeof globalThis", context), 'undefined');

	vm.runInContext(helpersScript([]), context);

	assert.equal(vm.runInContext('globalThis === window', context), true);
	assert.equal(vm.runInContext('typeof babelHelpers', context), 'object');
	assert.equal(vm.runInContext("new AggregateError([1], 'm').errors[0]", context), 1);
});

test('the shim leaves an existing globalThis alone', () => {
	const context = vm.createContext({});
	vm.runInContext('var window = this;', context);
	vm.runInContext(GLOBAL_THIS_SHIM, context);

	assert.equal(vm.runInContext('globalThis', context), vm.runInContext('this', context));
});
