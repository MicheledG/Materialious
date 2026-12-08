// Tests how the Android on-device proxy words an upstream failure (nodejsAndroid/handlers/proxy.js).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const androidDir = fileURLToPath(new URL('../nodejsAndroid/', import.meta.url));
const skip = existsSync(join(androidDir, 'node_modules', 'undici'))
	? false
	: 'run `npm ci` in nodejsAndroid first';

test('a connect failure with no message of its own is described by its codes', { skip }, () => {
	const { describeError } = createRequire(import.meta.url)(
		join(androidDir, 'handlers', 'proxy.js')
	);

	const refused = Object.assign(new Error('connect ETIMEDOUT 142.250.1.1:443'), {
		code: 'ETIMEDOUT'
	});
	const unreachable = Object.assign(new Error('connect ENETUNREACH 2a00::1:443'), {
		code: 'ENETUNREACH'
	});
	const aggregate = new AggregateError([refused, unreachable]);
	assert.equal(aggregate.message, '');
	const text = describeError(aggregate);
	assert.match(text, /ETIMEDOUT/);
	assert.match(text, /ENETUNREACH/);

	const wrapped = new TypeError('fetch failed', { cause: refused });
	assert.match(describeError(wrapped), /fetch failed/);
	assert.match(describeError(wrapped), /ETIMEDOUT/);

	assert.equal(describeError(new Error('')), 'Error');
	assert.equal(describeError(undefined), 'Unknown error');
});
