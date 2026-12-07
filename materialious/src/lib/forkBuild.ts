// The identity of a fork build, so a running page, PWA or APK can be told
// apart from an upstream release.
//
// Pure on purpose: no SvelteKit, Capacitor or browser import, so the
// formatting is unit-tested with `node --test test/`.

export const FORK_NAME = 'MicheledG fork';

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

/** `2026-12-07` for a Date, in UTC: the build date in the value, whatever the clock. */
export function utcDate(date: Date): string {
	return `${date.getUTCFullYear()}-${MONTHS[date.getUTCMonth()]}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/**
 * `1.19.9-fork.ab12cd3 (2026-12-07)` from the version, the short git sha and
 * the build day, or `undefined` when any of the three is missing: a build
 * without its parts shows nothing rather than a half identity.
 */
export function forkBuildId(
	version: string | undefined,
	shortSha: string | undefined,
	buildDate: string | undefined
): string | undefined {
	const parts = [version, shortSha, buildDate].map((part) => part?.trim());
	if (parts.some((part) => !part)) return undefined;
	const [versionPart, shaPart, datePart] = parts as [string, string, string];
	return `${versionPart}-fork.${shaPart} (${datePart})`;
}

/**
 * What the About page shows under the upstream version, or `undefined` when
 * the build is upstream's and has no fork identity.
 */
export function forkBuildLine(build: string | undefined): string | undefined {
	const trimmed = build?.trim();
	return trimmed ? `Fork build: ${trimmed}` : undefined;
}
