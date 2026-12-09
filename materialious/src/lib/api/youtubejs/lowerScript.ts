import { parseScript } from 'meriyah';

// Chromium 69 (Tizen 5.5) cannot parse `?.` or `??`, and the player script
// YouTube.js builds for the signature and n-parameter functions uses both.
// This rewrites them to ES2017 source before the script is evaluated.

interface Node {
	type: string;
	start: number;
	end: number;
	[key: string]: unknown;
}

const PREFIX = '(function(){';

function isNode(value: unknown): value is Node {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as Node).type === 'string' &&
		typeof (value as Node).start === 'number'
	);
}

function children(node: Node): Node[] {
	const found: Node[] = [];
	for (const key of Object.keys(node)) {
		const value = node[key];
		if (Array.isArray(value)) {
			for (const item of value) if (isNode(item)) found.push(item);
		} else if (isNode(value)) {
			found.push(value);
		}
	}
	return found.sort((a, b) => a.start - b.start);
}

export function lowerScript(source: string): string {
	const body = `${PREFIX}${source}\n})`;
	const program = parseScript(body, { ranges: true, next: true }) as unknown as Node;
	const temps: string[] = [];
	const temp = () => {
		const name = `_t${temps.length}`;
		temps.push(name);
		return name;
	};

	const text = (node: Node) => body.slice(node.start, node.end);

	function render(node: Node): string {
		if (node.type === 'ChainExpression') return chain(node.expression as Node);
		if (node.type === 'LogicalExpression' && node.operator === '??') {
			const t = temp();
			return `((${t}=(${render(node.left as Node)}))!=null?${t}:(${render(node.right as Node)}))`;
		}
		return splice(node);
	}

	function splice(node: Node): string {
		let out = '';
		let at = node.start;
		for (const child of children(node)) {
			if (child.start < at) continue;
			out += body.slice(at, child.start) + render(child);
			at = child.end;
		}
		return out + body.slice(at, node.end);
	}

	interface Link {
		guards: string[];
		object: string;
		suffix: string;
		expr: string;
	}

	function link(node: Node): Link {
		if (node.type === 'MemberExpression') {
			const base = node.object as Node;
			const sub = isLink(base) ? link(base) : plain(render(base));
			const guards = [...sub.guards];
			let object = sub.expr;
			if (node.optional) {
				const t = temp();
				guards.push(`(${t}=${object})==null`);
				object = t;
			}
			const property = node.property as Node;
			const suffix = node.computed ? `[${render(property)}]` : `.${text(property)}`;
			return { guards, object, suffix, expr: object + suffix };
		}
		const callee = node.callee as Node;
		const args = (node.arguments as Node[]).map(render).join(',');
		const sub = isLink(callee) ? link(callee) : plain(render(callee));
		const guards = [...sub.guards];
		if (!node.optional) {
			return { guards, object: '', suffix: '', expr: `${sub.expr}(${args})` };
		}
		const t = temp();
		if (callee.type === 'MemberExpression' && isLink(callee)) {
			const o = temp();
			guards.push(`(${o}=${sub.object},${t}=${o}${sub.suffix})==null`);
			return {
				guards,
				object: '',
				suffix: '',
				expr: `${t}.call(${o}${args ? ',' + args : ''})`
			};
		}
		guards.push(`(${t}=${sub.expr})==null`);
		return { guards, object: '', suffix: '', expr: `${t}(${args})` };
	}

	function isLink(node: Node) {
		return node.type === 'MemberExpression' || node.type === 'CallExpression';
	}

	function plain(expr: string): Link {
		return { guards: [], object: expr, suffix: '', expr };
	}

	function chain(node: Node): string {
		const result = link(node);
		if (!result.guards.length) return result.expr;
		return `(${result.guards.join('||')}?void 0:${result.expr})`;
	}

	const inner = (program.body as Node[])[0];
	const fn =
		(inner.expression as Node).type === 'FunctionExpression' ? (inner.expression as Node) : inner;
	const fnBody = fn.body as Node;
	const statements = (fnBody.body as Node[]).map((statement) => render(statement)).join('\n');
	return `${temps.length ? `var ${temps.join(',')};` : ''}${statements}`;
}

export function evalPlayerScript(source: string): unknown {
	try {
		return new Function(source)();
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		return new Function(lowerScript(source))();
	}
}
