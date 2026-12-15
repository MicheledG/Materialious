// Digital Asset Links: the file Android reads to learn that this site's
// `/link` addresses may open the native app directly (an `autoVerify` App Link)
// instead of asking which app to use. Verified against the certificate that signs
// the published APK (release android-v0.2.8 of MaterialiousNative); a build signed
// with any other key, including a debug build, is not matched and stays a browser link.

export const ANDROID_PACKAGE = 'it.micheledg.materialious';

/** SHA-256 of the household release signing certificate, as `apksigner verify --print-certs` prints it. */
export const ANDROID_RELEASE_CERT_SHA256 =
	'D3:4B:A6:D8:06:9E:6E:B9:CE:46:31:86:DF:D7:43:94:47:B8:F2:10:F7:61:2A:50:44:97:D6:FB:D9:EC:CA:D6';

export function assetLinks(): Array<{
	relation: string[];
	target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
}> {
	return [
		{
			relation: ['delegate_permission/common.handle_all_urls'],
			target: {
				namespace: 'android_app',
				package_name: ANDROID_PACKAGE,
				sha256_cert_fingerprints: [ANDROID_RELEASE_CERT_SHA256]
			}
		}
	];
}

export function assetLinksResponse(): Response {
	return new Response(JSON.stringify(assetLinks()), {
		headers: {
			'Content-Type': 'application/json',
			'Cache-Control': 'public, max-age=3600'
		}
	});
}
