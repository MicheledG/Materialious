// A static file server for a SvelteKit static build: gzip like the real host, the SPA fallback for
// pages, 404 for a missing file or an api call.
import { createServer } from 'node:http';
import { createSecureServer } from 'node:http2';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

// A throwaway self-signed certificate for 127.0.0.1, made once with openssl.
function localCertificate() {
	const dir = '/tmp/webr-cert';
	mkdirSync(dir, { recursive: true });
	if (!existsSync(`${dir}/key.pem`))
		execFileSync(
			'openssl',
			[
				'req',
				'-x509',
				'-newkey',
				'ec',
				'-pkeyopt',
				'ec_paramgen_curve:prime256v1',
				'-nodes',
				'-keyout',
				`${dir}/key.pem`,
				'-out',
				`${dir}/cert.pem`,
				'-days',
				'30',
				'-subj',
				'/CN=127.0.0.1',
				'-addext',
				'subjectAltName=IP:127.0.0.1'
			],
			{ stdio: 'ignore' }
		);
	return { key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) };
}

/** With `h2`, the build is served over HTTP/2 (TLS, self-signed), as a real host would. */
export async function serveBuild(buildDir, port, { h2 = false } = {}) {
	const root = path.resolve(buildDir);
	const TYPES = {
		'.html': 'text/html',
		'.js': 'text/javascript',
		'.mjs': 'text/javascript',
		'.css': 'text/css',
		'.json': 'application/json',
		'.svg': 'image/svg+xml',
		'.png': 'image/png',
		'.ttf': 'font/ttf',
		'.webmanifest': 'application/manifest+json',
		'.wasm': 'application/wasm'
	};
	const cache = new Map();
	const handler = (req, res) => {
		let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
		if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
			// The SPA fallback is for pages; a missing file or api call is a 404, as on the real host.
			if (path.extname(file) || new URL(req.url, 'http://x').pathname.startsWith('/api/')) {
				res.writeHead(404);
				res.end();
				return;
			}
			file = path.join(root, 'index.html');
		}
		const ext = path.extname(file);
		if (!cache.has(file)) {
			const body = readFileSync(file);
			cache.set(
				file,
				['.html', '.js', '.mjs', '.css', '.json', '.svg', '.wasm'].includes(ext)
					? gzipSync(body)
					: body
			);
		}
		const gz = ['.html', '.js', '.mjs', '.css', '.json', '.svg', '.wasm'].includes(ext);
		res.writeHead(200, {
			'content-type': TYPES[ext] ?? 'application/octet-stream',
			...(gz ? { 'content-encoding': 'gzip' } : {}),
			'cache-control': file.includes('/_app/immutable/')
				? 'public, max-age=31536000, immutable'
				: 'no-cache'
		});
		res.end(cache.get(file));
	};
	const server = h2
		? createSecureServer({ ...localCertificate(), allowHTTP1: true }, handler)
		: createServer(handler);
	await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
	return { base: `${h2 ? 'https' : 'http'}://127.0.0.1:${port}`, close: () => server.close() };
}
