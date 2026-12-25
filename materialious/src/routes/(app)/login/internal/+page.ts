import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { isOwnBackend } from '#lib/shared/index';

export async function load({ parent }) {
	// The root layout reads a remote server's config: a page opened on this address asks after it.
	await parent();

	if (!isOwnBackend()?.internalAuth) {
		goto(resolve('/(app)'), { replace: true });
	}
}
