// The channel Shorts fallback wired to YouTube: one InnerTube browse call per
// page, remembered for thirty minutes. These are API calls, not video loads.
import {
	isChannelId,
	parseChannelShorts,
	shortsBrowseBody,
	ShortsCache,
	type ChannelShorts
} from './shorts';

const CLIENT = {
	clientName: 'WEB',
	clientVersion: process.env.PLAIN_WEB_CLIENT_VERSION || '2.20260708.00.00'
};
const UA =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchPage(channelId: string, continuation?: string): Promise<ChannelShorts> {
	const response = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
		method: 'POST',
		signal: AbortSignal.timeout(20_000),
		headers: {
			'Content-Type': 'application/json',
			'User-Agent': UA,
			'X-YouTube-Client-Name': '1',
			'X-YouTube-Client-Version': CLIENT.clientVersion,
			Origin: 'https://www.youtube.com',
			Referer: 'https://www.youtube.com/'
		},
		body: JSON.stringify({
			context: { client: { ...CLIENT, hl: 'en', gl: 'US', userAgent: UA } },
			...shortsBrowseBody(channelId, continuation)
		})
	});
	if (!response.ok) throw new Error(`InnerTube browse answered ${response.status}`);
	return parseChannelShorts(await response.json(), channelId);
}

const cache = new ShortsCache(fetchPage);

export function channelShorts(channelId: string, continuation?: string): Promise<ChannelShorts> {
	if (!isChannelId(channelId)) return Promise.resolve({ videos: [] });
	return cache.get(channelId, continuation);
}
