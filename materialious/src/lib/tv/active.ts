import { isTizenTv } from '#lib/platform';

/**
 * Whether the app draws the TV interface (src/lib/tv): on a Samsung TV's web
 * engine. It replaces the routed pages entirely, with its own screens, plain
 * CSS and a remote-only focus model.
 */
export function tvUiActive(): boolean {
	return isTizenTv();
}

/** The one route the TV interface lives on; every other address is mapped onto a screen. */
export const TV_ROUTE = '/tvapp';
