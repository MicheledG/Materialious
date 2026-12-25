import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { isAddingAccount } from '#lib/auth';
import { isOwnBackend } from '#lib/shared/index';

export async function load({ parent }) {
	// The root layout reads a remote server's config: a page opened on this address asks after it.
	await parent();

	if (!isOwnBackend()?.internalAuth) {
		// An account being added here is an Invidious one: leaving the sign-in pages would end it.
		goto(resolve(isAddingAccount() ? '/(app)/login/invidious' : '/(app)'), { replace: true });
	}
}
