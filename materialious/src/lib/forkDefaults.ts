/**
 * The server this fork's builds point at until the user types another one.
 * `VITE_DEFAULT_MATERIALIOUS_BACKEND` overrides it at build time.
 */
export const DEFAULT_MATERIALIOUS_BACKEND: string =
	(import.meta.env?.VITE_DEFAULT_MATERIALIOUS_BACKEND as string | undefined) ||
	'https://yt.miro.micheledg.it';
