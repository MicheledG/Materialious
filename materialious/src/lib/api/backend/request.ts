import { getMaterialiousAuthHeaders, getMaterialiousBackendUrl } from '#lib/backend';

export function backendFetch(path: string, options: RequestInit = {}): Promise<Response> {
	const url = `${getMaterialiousBackendUrl()}${path}`;

	// A string body here is always JSON. Left unlabelled the browser sends it as
	// text/plain, which the backend's cross-site guard refuses from a page on
	// another origin (the TV app on file://) before the route reads it.
	// A bodyless DELETE, PUT or PATCH is refused the same way, so those carry the label too.
	const method = (options.method ?? 'GET').toUpperCase();
	const contentType =
		typeof options.body === 'string' || ['DELETE', 'PUT', 'PATCH'].includes(method)
			? { 'Content-Type': 'application/json' }
			: undefined;

	return fetch(url, {
		...options,
		headers: {
			...contentType,
			...getMaterialiousAuthHeaders(),
			...options.headers
		}
	});
}
