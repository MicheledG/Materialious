import qrcode from './qrcode-generator.js';

/**
 * The QR code for `text` as one SVG path of unit squares (viewBox `0 0 size size`),
 * with no quiet zone: the caller draws the white margin. Error correction M
 * survives a glare patch or a slightly dirty TV panel, and a 60-character
 * address still fits version 4 (33 modules), so each module stays large.
 */
export function qrPath(text: string): { size: number; path: string } {
	const code = qrcode(0, 'M');
	code.addData(text);
	code.make();
	const size = code.getModuleCount();
	let path = '';
	for (let row = 0; row < size; row++) {
		let col = 0;
		while (col < size) {
			if (!code.isDark(row, col)) {
				col++;
				continue;
			}
			let end = col;
			while (end < size && code.isDark(row, end)) end++;
			path += `M${col} ${row}h${end - col}v1h${col - end}z`;
			col = end;
		}
	}
	return { size, path };
}
