import { persistedStoreKeys } from '#lib/externalSettings/settings';
import { getUser } from '#lib/server/user';
import { error } from '@sveltejs/kit';
import z from 'zod';

// Every stored setting of the signed-in user in one answer, so the app need
// not ask once per key (and log a 404 for each key never saved). getUser
// answers 401 without a session, and only this user's rows are read.
export async function GET({ locals }) {
	const user = await getUser(locals.userId);
	const rows = await user.getAllKeyValues();

	return Response.json(rows.filter((row) => persistedStoreKeys.includes(row.key)));
}

const zReplace = z.object({
	rows: z
		.array(
			z.object({
				key: z.string(),
				valueCipher: z.string().max(3000),
				valueNonce: z.string().max(255)
			})
		)
		.max(100),
	remove: z.array(z.string()).max(100).default([])
});

// Several rows at once, all or none: the parts of one long value never mix with another device's.
export async function POST({ locals, request }) {
	const user = await getUser(locals.userId);

	const body = zReplace.safeParse(await request.json());
	if (!body.success) throw error(400);
	const keys = [...body.data.rows.map((row) => row.key), ...body.data.remove];
	if (keys.some((key) => !persistedStoreKeys.includes(key))) throw error(400);

	await user.replaceKeyValues(body.data.rows, body.data.remove);

	return new Response();
}
