import type { ResolvedUrl } from '../model';
import { buildPath, fetchErrorHandle, fetchInvidious } from './request';

export async function getResolveUrlInvidious(url: string): Promise<ResolvedUrl> {
	const path = buildPath('resolveurl');
	path.searchParams.set('url', url);

	const resp = await fetchErrorHandle(await fetchInvidious(path));
	return await resp.json();
}
