// The listener for the Tizen build's diagnostics beacon (scripts/tizenBeacon.mjs):
//
//   node scripts/tizenBeaconListener.mjs [host] [port] [file] [shots-dir]
//
// Prints each line the TV sends and appends it to the file (default
// /tmp/tizen-console.log). It binds to the LAN address of this machine, not to
// every interface: pass the host explicitly if it is not 192.168.1.17.
//
// It also serves commands to the page, which polls /cmd once a second:
//   curl 'http://HOST:PORT/queue?op=shot&name=home'   (op: shot | dump | both | eval&js=...)
// The answers land in the shots directory (default /tmp/tvlive/shots) as
// <name>.jpg (a html2canvas render) and <name>.json (focus, scrollers, overflow).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const host = process.argv[2] ?? '192.168.1.17';
const port = Number(process.argv[3] ?? 6769);
const file = process.argv[4] ?? '/tmp/tizen-console.log';
const shots = process.argv[5] ?? '/tmp/tvlive/shots';
mkdirSync(shots, { recursive: true });
const queue = [];
const cors = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Headers': '*',
	'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};
const safe = (name) => String(name ?? 'x').replace(/[^\w.-]/g, '_');

createServer((request, response) => {
	const url = new URL(request.url ?? '/', 'http://beacon');
	if (request.method === 'OPTIONS') {
		response.writeHead(204, cors);
		return response.end();
	}
	if (url.pathname === '/log') {
		const line = `${new Date().toISOString()} [${url.searchParams.get('k')}] ${url.searchParams.get('m')}`;
		console.log(line);
		appendFileSync(file, `${line}\n`);
	} else if (url.pathname === '/queue') {
		queue.push(Object.fromEntries(url.searchParams));
		response.writeHead(200, cors);
		return response.end(`queued ${queue.length}\n`);
	} else if (url.pathname === '/cmd') {
		response.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
		return response.end(queue.length ? JSON.stringify(queue.shift()) : '');
	} else if (url.pathname === '/shot' || url.pathname === '/state') {
		const chunks = [];
		request.on('data', (chunk) => chunks.push(chunk));
		request.on('end', () => {
			const body = Buffer.concat(chunks).toString();
			const name = safe(url.searchParams.get('name'));
			if (url.pathname === '/shot') {
				writeFileSync(
					`${shots}/${name}.jpg`,
					Buffer.from(body.replace(/^data:[^,]*,/, ''), 'base64')
				);
			} else {
				writeFileSync(`${shots}/${name}.json`, body);
			}
			console.log(
				`${new Date().toISOString()} saved ${url.pathname} ${name} (${body.length} bytes)`
			);
			response.writeHead(204, cors);
			response.end();
		});
		return;
	}
	response.writeHead(204, cors);
	response.end();
}).listen(port, host, () =>
	console.log(`beacon listener on http://${host}:${port}/log -> ${file}, shots in ${shots}`)
);
