import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { lowerScript } from '../src/lib/api/youtubejs/lowerScript.ts';

const run = (src: string) => new Function(lowerScript(src))();

test('optional member chain short-circuits', () => {
	assert.equal(run('var a={b:{c:3}}; return [a?.b?.c, a.x?.y.z, a?.["b"].c];').join(), '3,,3');
	assert.equal(run('var a=null; return a?.b.c.d;'), undefined);
});

test('optional call keeps this', () => {
	assert.equal(run('var a={v:5,f(){return this.v}}; return a.f?.();'), 5);
	assert.equal(run('var a={v:5}; return a.f?.();'), undefined);
	assert.equal(run('var a={v:5,f(x){return this.v+x}}; return a?.f(2);'), 7);
});

test('nullish coalescing', () => {
	assert.equal(run('return null ?? 0 ?? 4;'), 0);
	assert.equal(run('return undefined ?? (1, 2);'), 2);
	assert.equal(run('var f=(x)=>x ?? "d"; return f(undefined)+f(0);'), 'd0');
});

test('lowered output parses without ES2020 syntax', () => {
	const out = lowerScript('return a?.b ?? c;');
	assert.ok(!out.includes('?.') && !out.includes('??'));
});

test(
	'real player script lowers when available',
	{ skip: !existsSync('/tmp/night3/player/out.js') },
	() => {
		const src = readFileSync('/tmp/night3/player/out.js', 'utf8');
		const out = lowerScript(src);
		assert.doesNotThrow(() => new Function(out));
	}
);
