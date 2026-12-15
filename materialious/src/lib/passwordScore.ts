// zxcvbn scoring, loaded on first use: its word lists are about 0.8 MB gzipped and only the
// password fields need them.
let scorer: Promise<(password: string) => number> | undefined;

/** 0 (very weak) to 4 (very strong). */
export function passwordScore(password: string): Promise<number> {
	scorer ??= (async () => {
		const [{ ZxcvbnFactory }, common, en] = await Promise.all([
			import('@zxcvbn-ts/core'),
			import('@zxcvbn-ts/language-common'),
			import('@zxcvbn-ts/language-en')
		]);
		const zxcvbn = new ZxcvbnFactory({
			dictionary: { ...common.dictionary, ...en.dictionary },
			graphs: common.adjacencyGraphs,
			translations: en.translations
		});
		return (value: string) => zxcvbn.check(value).score;
	})();
	return scorer.then((score) => score(password));
}
