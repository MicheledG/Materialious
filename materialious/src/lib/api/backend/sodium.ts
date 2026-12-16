// libsodium is about 1 MB of script and inlined wasm. It is only needed once someone signs in, links
// a device or starts a watch party, so it is fetched then instead of riding in the first bundle.
let loading: Promise<typeof import('libsodium-wrappers-sumo').default> | undefined;

export function loadSodium() {
	loading ??= import('libsodium-wrappers-sumo').then(async ({ default: sodium }) => {
		await sodium.ready;
		return sodium;
	});
	return loading;
}
