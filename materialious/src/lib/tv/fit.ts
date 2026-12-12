// A card's meta line is "channel · views · age". When it does not fit one line the
// views go first and the age stays, as on YouTube TV; the channel is cut last. The
// channel is the one part that shrinks, so a full line means the channel was cut.

export function fitMeta(node: HTMLElement) {
	const run = () => {
		node.classList.remove('tv-meta-short');
		const channel = node.querySelector<HTMLElement>('.tv-meta-channel');
		if (channel && channel.scrollWidth > channel.clientWidth + 1) node.classList.add('tv-meta-short');
	};
	run();
	const later = setTimeout(run, 500);
	return {
		destroy() {
			clearTimeout(later);
		}
	};
}
