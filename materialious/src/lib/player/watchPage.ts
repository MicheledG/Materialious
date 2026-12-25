/** The video of the watch page at `pathname`, or undefined when it is not a watch page. */
export function watchPageVideo(pathname: string): string | undefined {
	return /\/watch\/([^/]+)/.exec(pathname)?.[1];
}
