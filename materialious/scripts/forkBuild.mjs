// The Vite `define` value for `import.meta.env.FORK_BUILD`, worked out once
// per build: the FORK_BUILD environment variable when a workflow sets it, else
// the version, the short git sha and the build day when git is available, else
// undefined so an upstream build shows no fork identity at all.
//
// Plain JavaScript on purpose: Vite bundles this config-time helper itself, so
// it carries no type annotations — including in temporary constants under an
// `.mjs` name.
import { execFileSync } from 'node:child_process';

const GIT_TIMEOUT_MS = 5000;

/** `1.19.9-fork.ab12cd3 (2026-12-07)`, or undefined when any part is missing. */
export function composeForkBuild(version, shortSha, date) {
	const sha = shortSha?.trim();
	if (!version.trim() || !sha) return undefined;
	const day = date.toISOString().slice(0, 10);
	return `${version.trim()}-fork.${sha} (${day})`;
}

function gitShortSha(cwd) {
	try {
		const sha = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
			cwd,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			timeout: GIT_TIMEOUT_MS
		}).trim();
		return sha || undefined;
	} catch {
		// No git, no repository, or no history: the build has no fork identity.
		return undefined;
	}
}

/** The FORK_BUILD to inject: the env var if set, else computed from git, else undefined. */
export function resolveForkBuild(version, cwd, env = process.env) {
	const fromEnv = env.FORK_BUILD?.trim();
	if (fromEnv) return fromEnv;
	return composeForkBuild(version, gitShortSha(cwd), new Date());
}
