// Edits of the caption rules list behind the settings UI of both interfaces.
import { type CaptionAction, type CaptionRule, type CaptionRules } from './captionRules';

export const captionActions: CaptionAction[] = ['off', 'uploaded', 'auto', 'translate'];

export function withRule(rules: CaptionRules): CaptionRules {
	return { v: 1, rules: [...rules.rules, { match: '*', action: 'uploaded', lang: 'en' }] };
}

export function withoutRule(rules: CaptionRules, index: number): CaptionRules {
	return { v: 1, rules: rules.rules.filter((_, i) => i !== index) };
}

export function movedUp(rules: CaptionRules, index: number): CaptionRules {
	if (index <= 0 || index >= rules.rules.length) return rules;
	const next = [...rules.rules];
	[next[index - 1], next[index]] = [next[index], next[index - 1]];
	return { v: 1, rules: next };
}

export function changed(
	rules: CaptionRules,
	index: number,
	patch: Partial<CaptionRule>
): CaptionRules {
	const next = rules.rules.map((rule, i) => {
		if (i !== index) return rule;
		const merged: CaptionRule = { ...rule, ...patch };
		if (merged.action === 'off') delete merged.lang;
		else merged.lang ??= 'en';
		return merged;
	});
	return { v: 1, rules: next };
}
