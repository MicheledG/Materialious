import { mintPoTokenOffThread } from '@materialious/shared/jsdomOffThread';
import { error } from '@sveltejs/kit';
import z from 'zod';
import { isOwnBackend } from '#lib/shared/index';

const zPoTokenGenSchema = z.object({
	requestKey: z.string(),
	// The content binding the token is minted for (the video ID).
	contextData: z.string().min(1),
	forceRefresh: z.boolean().default(false)
});

export async function POST({ request, locals }) {
	if (isOwnBackend()?.requireAuth && !locals.userId) {
		throw error(401);
	}

	const data = zPoTokenGenSchema.safeParse(await request.json());

	if (!data.success) {
		throw error(400, 'Invalid request');
	}

	const { requestKey, contextData, forceRefresh } = data.data;

	try {
		return new Response(await mintPoTokenOffThread(requestKey, contextData, forceRefresh), {
			status: 200
		});
	} catch (err) {
		// Which stage failed, and how long it took: the message alone does not
		// say where a mint stopped. Never the token, the challenge or the
		// integrity token.
		const details =
			err && typeof err === 'object' && 'diagnostics' in err
				? (err as { diagnostics: unknown }).diagnostics
				: err instanceof Error
					? { message: err.message }
					: { error: String(err) };
		console.error('Failed to generate PO token:', JSON.stringify(details));
		throw error(500, 'Failed to generate PO token');
	}
}
