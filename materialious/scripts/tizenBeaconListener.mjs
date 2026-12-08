// The listener for the Tizen build's diagnostics beacon (scripts/tizenBeacon.mjs):
//
//   node scripts/tizenBeaconListener.mjs [host] [port] [file]
//
// Prints each line the TV sends and appends it to the file (default
// /tmp/tizen-console.log). It binds to the LAN address of this machine, not to
// every interface: pass the host explicitly if it is not 192.168.1.17.
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';

const host = process.argv[2] ?? '192.168.1.17';
const port = Number(process.argv[3] ?? 6769);
const file = process.argv[4] ?? '/tmp/tizen-console.log';

createServer((request, response) => {
	const url = new URL(request.url ?? '/', 'http://beacon');
	if (url.pathname === '/log') {
		const line = `${new Date().toISOString()} [${url.searchParams.get('k')}] ${url.searchParams.get('m')}`;
		console.log(line);
		appendFileSync(file, `${line}\n`);
	}
	response.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
	response.end();
}).listen(port, host, () =>
	console.log(`beacon listener on http://${host}:${port}/log -> ${file}`)
);
