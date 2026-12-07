// APIs for `npm run build:tizen` (see docs/FORK.md, "Tizen TV").
//
// A Samsung Tizen 5.5 TV runs Chromium 69; the Tizen build's scripts call APIs it
// does not have. This plugin defines them in one module, which every module under
// src/ imports first: Vite keeps a chunk's imports in source order, so that module
// evaluates before the code that uses the methods. Each definition is skipped
// where the browser already has the method, and the plugin exists only in the
// Tizen build.
//
const POLYFILLS = 'tizen-polyfills';
const IMPORT = `import '${POLYFILLS}';\n`;
const VIRTUAL_ID = '\0tizen-polyfills';
// A component's script arrives as `<Name>.svelte.js`; its styles arrive as
// `<Name>.svelte.css` or `<Name>.svelte?type=style`, and take no import.
const PROJECT_SCRIPT = /\.(ts|js|mjs)$/;

const POLYFILL_SOURCE = `
const define = (target, name, value) => {
	if (target && target[name] === undefined) {
		Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
	}
};
define(Object, 'fromEntries', (entries) => {
	const object = {};
	for (const pair of entries) object[pair[0]] = pair[1];
	return object;
});
define(Object, 'hasOwn', (object, key) => Object.prototype.hasOwnProperty.call(object, key));
if (typeof Promise !== 'undefined') {
	define(Promise, 'allSettled', (promises) =>
		Promise.all(Array.from(promises, (promise) => Promise.resolve(promise).then(
			(value) => ({ status: 'fulfilled', value }),
			(reason) => ({ status: 'rejected', reason })
		)))
	);
	define(Promise, 'any', (promises) =>
		new Promise((resolve, reject) => {
			let pending = 0;
			for (const promise of promises) {
				pending += 1;
				Promise.resolve(promise).then(resolve, (reason) => {
					pending -= 1;
					if (pending === 0) reject(reason);
				});
			}
		})
	);
}
// A fetch's own abort signal: a timer aborts it, so a request that hangs is
// dropped rather than left to the TV.
define(AbortSignal, 'timeout', (milliseconds) => {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), milliseconds);
	controller.signal.addEventListener('abort', () => clearTimeout(timer));
	return controller.signal;
});
if (typeof queueMicrotask === 'undefined') define(globalThis, 'queueMicrotask', (callback) => Promise.resolve().then(callback));
if (typeof structuredClone === 'undefined') {
	// What the app clones (a settings object from the server) is JSON; a value this
	// cannot copy is one the app does not clone.
	define(globalThis, 'structuredClone', (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value))));
}
if (typeof String.prototype.replaceAll === 'undefined') {
	define(String.prototype, 'replaceAll', function (search, replacement) {
		if (search instanceof RegExp && !search.global) {
			throw new TypeError('replaceAll must be called with a global RegExp');
		}
		return this.split(search).join(replacement);
	});
}
// The settings screen walks the side nav with it to find its last link.
const at = function at(index) {
	const length = this.length;
	const from = index < 0 ? length + index : index;
	return from < 0 || from >= length ? undefined : this[from];
};
define(Array.prototype, 'at', at);
if (typeof String.prototype.at === 'undefined') define(String.prototype, 'at', at);
`;

export default function tizenPolyfills() {
	return {
		name: 'tizen-polyfills',
		apply: 'build',
		enforce: 'pre',
		resolveId(id) {
			// Every environment resolves the import; only the client runs the code.
			return id === POLYFILLS || id === VIRTUAL_ID ? VIRTUAL_ID : null;
		},
		load(id) {
			return id === VIRTUAL_ID ? POLYFILL_SOURCE : null;
		},
		transform(code, id) {
			if (id === VIRTUAL_ID) return null;
			// The server build imports the same sources; a polyfill belongs to the page.
			if (this.environment?.name !== 'client') return null;
			if (!id.includes('/src/') || !PROJECT_SCRIPT.test(id.split('?')[0])) return null;
			return `${IMPORT}${code}`;
		}
	};
}
