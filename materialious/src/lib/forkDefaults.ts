import { getPublicEnv } from '#lib/env';
import { ensureNoTrailingSlash } from '#lib/utils';

/**
 * The server this fork's builds point at until the user types another one.
 * `PUBLIC_DEFAULT_MATERIALIOUS_BACKEND` at build time replaces it.
 */
export const DEFAULT_MATERIALIOUS_BACKEND: string = ensureNoTrailingSlash(
	(getPublicEnv('DEFAULT_MATERIALIOUS_BACKEND') as string | undefined) ||
		'https://yt.miro.micheledg.it'
);
