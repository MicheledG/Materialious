import { isOwnBackend } from '#lib/shared/index';
import { error } from '@sveltejs/kit';

export async function GET() {
	const backend = isOwnBackend();
	if (!backend) throw error(404, 'Not found');

	return Response.json({
		...backend,
		version: import.meta.env.APP_VERSION,
		// Present only on a fork build; an upstream image answers without it.
		...(import.meta.env.FORK_BUILD ? { forkBuild: import.meta.env.FORK_BUILD } : {}),
		backend: 'materialious'
	});
}
