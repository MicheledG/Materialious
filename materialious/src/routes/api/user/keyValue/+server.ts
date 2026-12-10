import { persistedStoreKeys } from '#lib/externalSettings/settings';
import { getUser } from '#lib/server/user';

// Every stored setting of the signed-in user in one answer, so the app need
// not ask once per key (and log a 404 for each key never saved). getUser
// answers 401 without a session, and only this user's rows are read.
export async function GET({ locals }) {
	const user = await getUser(locals.userId);
	const rows = await user.getAllKeyValues();

	return Response.json(rows.filter((row) => persistedStoreKeys.includes(row.key)));
}
