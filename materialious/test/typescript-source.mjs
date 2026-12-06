// Lets `node --test` run the plain TypeScript modules under `src/lib` with
// only Node's type stripping: a relative specifier without an extension, or
// with the `.js` one Vite allows for TypeScript sources, resolves to the
// `.ts` file. A module that imports `svelte/store`, SvelteKit or the browser
// cannot be loaded this way, so keep such imports out of modules that are
// tested.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const candidates = (specifier) => {
	if (specifier.endsWith('.js')) return [specifier.replace(/\.js$/, '.ts')];
	if (/\.[a-z]+$/i.test(specifier)) return [];
	return [`${specifier}.ts`, `${specifier}/index.ts`];
};

registerHooks({
	resolve(specifier, context, next) {
		if (context.parentURL && (specifier.startsWith('./') || specifier.startsWith('../'))) {
			const target = new URL(specifier, context.parentURL);
			if (!target.protocol.startsWith('file:')) return next(specifier, context);

			for (const candidate of candidates(specifier)) {
				const url = new URL(candidate, context.parentURL);
				if (existsSync(fileURLToPath(url))) return next(url.href, context);
			}
		}

		return next(specifier, context);
	}
});
