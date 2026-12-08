// Turns the Tizen site's ES modules into one classic script (`npm run build:tizen`).
//
// A packaged TV app runs from `file://`, where Chromium 69 refuses to load an ES
// module at all (a `<script type=module src>` and `import()` both fail, though
// an XMLHttpRequest of the same file succeeds) — the page stays dark. So the
// site is built as one bundle (SvelteKit's `bundleStrategy: 'single'`, vite
// config), and that bundle and the public environment are rebuilt here as an
// IIFE the page loads with a plain `<script src>`.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import binaryen from 'binaryen';
import { rolldown } from 'rolldown';

/**
 * The site's `index.html` made to start the app from the classic script. The
 * app reads its environment from SvelteKit's global while its modules evaluate,
 * so the global is defined, with the environment inline, before the script.
 */
export function classicDocument(html, script, env) {
	const block =
		/<script>\s*\{\s*(__sveltekit_\w+) = \{([\s\S]*?)env: null([\s\S]*?)\};[\s\S]*?<\/script>/.exec(
			html
		);
	if (!block) throw new Error('index.html does not start the app the way the Tizen build expects.');

	const globalName = block[1];
	const define = `<script>\n\t\t\t${globalName} = {${block[2]}env: ${JSON.stringify(env)}${block[3]}};\n\t\t\t</script>`;

	return html
		.replace(/\s*<link href="[^"]*" rel="modulepreload">/g, '')
		.replace(
			block[0],
			`${define}\n\t\t\t<script src="${script}"></script>\n\t\t\t<script>__materialiousTizen.start(document.currentScript.parentElement);</script>`
		);
}

/**
 * `wasm` rewritten as WebAssembly 1.0: Chromium 69 decodes no bulk-memory
 * (`memory.copy`/`fill`, which also adds a data-count section), sign-extension
 * or saturating-conversion instruction, and libsodium's module uses all three.
 */
export function lowerWasm(wasm) {
	const module = binaryen.readBinary(wasm);
	try {
		const f = binaryen.Features;
		module.setFeatures(
			f.BulkMemory | f.BulkMemoryOpt | f.SignExt | f.NontrappingFPToInt | f.MutableGlobals
		);
		module.runPasses([
			'signext-lowering',
			'llvm-nontrapping-fptoint-lowering',
			'llvm-memory-copy-fill-lowering'
		]);
		module.setFeatures(f.MVP);
		if (!module.validate()) throw new Error('A WebAssembly module did not lower to 1.0.');
		return Buffer.from(module.emitBinary());
	} finally {
		module.dispose();
	}
}

/**
 * The base64 WebAssembly modules the script embeds, lowered in place. The
 * decoder emscripten writes beside a module carries its sizes as numbers (the
 * encoded length, and the decoded one less its padding), so those are rewritten
 * for the module that replaces it.
 */
export function lowerEmbeddedWasm(script) {
	let count = 0;
	const literal = /`(AGFzbQ[A-Za-z0-9+/]+={0,2})`/g;
	let result = '';
	let last = 0;
	for (const match of script.matchAll(literal)) {
		const encoded = match[1];
		const lowered = lowerWasm(Buffer.from(encoded, 'base64')).toString('base64');

		const window = 1500;
		const from = Math.max(last, match.index - window);
		let before = script.slice(from, match.index);
		const sizes = new Map([
			[String(encoded.length), String(lowered.length)],
			[String(encoded.length - 2), String(lowered.length - 2)],
			[String(encoded.length - 1), String(lowered.length - 1)],
			[String((encoded.length / 4) * 3), String((lowered.length / 4) * 3)]
		]);
		let patched = 0;
		before = before.replace(/\b\d{4,}\b/g, (number) => {
			if (!sizes.has(number)) return number;
			patched += 1;
			return sizes.get(number);
		});
		if (patched < 3) throw new Error('The size of an embedded WebAssembly module was not found.');

		result += script.slice(last, from) + before + `\`${lowered}\``;
		last = match.index + match[0].length;
		count += 1;
	}
	return { script: result + script.slice(last), count };
}

/** Bundles the site's entry module and `env.js` into `_app/immutable/app.js`. */
export async function bundleClassic(site) {
	const immutable = join(site, '_app', 'immutable');
	const bundle = readdirSync(immutable).find((name) => /^bundle\..*\.js$/.test(name));
	if (!bundle) throw new Error(`No bundle in ${immutable}: build with bundleStrategy 'single'.`);

	const envFile = join(site, '_app', 'env.js');
	const env = new Function(
		`return ${/export\s+const\s+env\s*=\s*([\s\S]*?);?\s*$/.exec(readFileSync(envFile, 'utf8'))?.[1]}`
	)();
	if (!env || typeof env !== 'object')
		throw new Error('_app/env.js is not the environment module the Tizen build expects.');

	const entry = join(site, '_app', 'entry.mjs');
	writeFileSync(
		entry,
		`import { start } from './immutable/${bundle}';\nglobalThis.__materialiousTizen = { start };\n`
	);

	try {
		const build = await rolldown({
			input: entry,
			platform: 'browser',
			logLevel: 'silent',
			transform: { define: { 'import.meta.url': '__tizenMetaUrl' } }
		});
		await build.write({
			file: join(immutable, 'app.js'),
			format: 'iife',
			codeSplitting: false,
			// What `import.meta.url` stands for: the script's own address.
			banner: 'var __tizenMetaUrl = document.currentScript.src;',
			minify: false
		});
	} finally {
		rmSync(entry, { force: true });
	}
	const app = join(immutable, 'app.js');
	const { script, count } = lowerEmbeddedWasm(readFileSync(app, 'utf8'));
	// A module worker is not available at Chromium 69; the worker files are classic scripts.
	writeFileSync(app, script.replace(/(__tizenMetaUrl\)), \{ type: `module` \}\)/g, '$1)'));
	console.log(`Tizen build: ${count} embedded WebAssembly module(s) lowered to 1.0`);
	rmSync(join(immutable, bundle));
	rmSync(envFile);
	return { script: 'immutable/app.js', env };
}
