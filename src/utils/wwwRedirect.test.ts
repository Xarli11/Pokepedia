import { describe, expect, it } from 'vitest';
import { appendForwardSlash, collapseDuplicateTrailingSlashes, hasFileExtension, isInternalPath } from '@astrojs/internal-helpers/path';
import { canonicalPath, wwwRedirect } from './wwwRedirect';

const location = (url: string, init?: RequestInit) => wwwRedirect(new Request(url, init))?.headers.get('location');

describe('wwwRedirect', () => {
	it('answers 301 to the apex, keeping path and query', () => {
		const response = wwwRedirect(new Request('https://www.pokepedia.app/es/pokemon/pikachu/?gen=1&q=a%20b&q=c'));
		expect(response?.status).toBe(301);
		expect(response?.headers.get('location')).toBe('https://pokepedia.app/es/pokemon/pikachu/?gen=1&q=a%20b&q=c');
	});

	it('goes straight to https and to the trailing slash, in one hop', () => {
		expect(location('http://www.pokepedia.app/es/pokemon/pikachu?x=1')).toBe('https://pokepedia.app/es/pokemon/pikachu/?x=1');
		expect(location('https://www.pokepedia.app')).toBe('https://pokepedia.app/');
		expect(location('https://www.pokepedia.app/sitemap.xml')).toBe('https://pokepedia.app/sitemap.xml');
	});

	it('ignores case, port and a trailing dot in the host', () => {
		for (const host of ['WWW.Pokepedia.APP', 'www.pokepedia.app:443', 'www.pokepedia.app.']) {
			expect(location(`https://${host}/es/`)).toBe('https://pokepedia.app/es/');
		}
	});

	it('leaves every other host alone, so the target can never redirect again', () => {
		for (const host of ['pokepedia.app', 'pokepedia-ean.pages.dev', 'test.pokepedia.app', 'wwwxpokepedia.app', 'www.pokepedia.app.evil.example']) {
			expect(wwwRedirect(new Request(`https://${host}/es/`)), host).toBeNull();
		}
	});

	it('cannot be turned into an open redirect', () => {
		for (const path of ['//evil.example', '/\\evil.example', '/%2F%2Fevil.example', '/@evil.example', '/?next=https://evil.example', '/https://evil.example']) {
			const target = location(`https://www.pokepedia.app${path}`)!;
			expect(new URL(target).host, path).toBe('pokepedia.app');
		}
	});

	it('uses 301 for HEAD and POST too', () => {
		for (const method of ['HEAD', 'POST']) {
			expect(wwwRedirect(new Request('https://www.pokepedia.app/es/', { method }))?.status).toBe(301);
		}
	});
});

describe('canonicalPath', () => {
	// The same steps as App#redirectTrailingSlash with trailingSlash: 'always'.
	const astro = (path: string) => {
		if (path === '/' || isInternalPath(path)) return path;
		const collapsed = collapseDuplicateTrailingSlashes(path, true);
		if (collapsed !== path) return collapsed;
		return hasFileExtension(path) ? path : appendForwardSlash(path);
	};

	it('agrees with Astro', () => {
		for (const path of ['/', '/es', '/es/', '/es//', '/es///', '//', '/es/pokemon/25', '/sitemap.xml', '/a.b/c', '/og/v1/es/pokemon/pikachu.png/', '/_astro/x', '/.well-known/x', '/search-index/es.json', '//evil.example']) {
			expect(canonicalPath(path), path).toBe(astro(path));
		}
	});
});
