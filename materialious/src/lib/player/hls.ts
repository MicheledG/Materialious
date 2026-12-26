import shaka from 'shaka-player/dist/shaka-player.ui';

class HlsTransmuxer extends shaka.transmuxer.TsTransmuxer {
	private aacTransmuxer?: shaka.transmuxer.AacTransmuxer;

	public override transmux(
		data: BufferSource,
		stream: shaka.extern.Stream,
		reference: shaka.media.SegmentReference | null,
		duration: number,
		contentType: string
	): Promise<shaka.extern.TransmuxerOutput> {
		const bytes = shaka.util.BufferUtils.toUint8(data);
		// YouTube serves packed AAC in audio renditions named seg.ts. Shaka's
		// TS fallback (still in 5.3.6) scans the AAC payload for MP3 before checking ADTS,
		// so an MP3-like byte pattern in valid AAC can trigger error 3018.
		if (
			reference &&
			contentType === 'audio' &&
			stream.codecs.startsWith('mp4a.') &&
			!shaka.util.TsParser.probe(bytes)
		) {
			this.aacTransmuxer ??= new shaka.transmuxer.AacTransmuxer('audio/aac');
			// The ID3 tag stays on: Shaka reads the segment's place from it, here and when it
			// computes the offset of the source buffer.
			return this.aacTransmuxer.transmux(data, stream, reference, duration);
		}

		return super.transmux(data, stream, reference, duration, contentType);
	}

	public override destroy(): void {
		this.aacTransmuxer?.destroy();
		this.aacTransmuxer = undefined;
		super.destroy();
	}
}

let registered = false;

export function registerHlsTransmuxer(): void {
	if (registered) return;
	const engine = shaka.transmuxer.TransmuxerEngine;
	for (const mimeType of ['video/mp2t', 'audio/mp2t']) {
		engine.registerTransmuxer(
			mimeType,
			() => new HlsTransmuxer(mimeType),
			engine.PluginPriority.APPLICATION
		);
	}
	registered = true;
}
