// www → apex. It runs in the Worker entry (src/worker.ts), before Astro: Astro
// adds the trailing slash before the middleware, which would make two hops.

const WWW_HOSTS = new Set(['www.pokepedia.app', 'www.pokepedia.app.']);
// Fixed on purpose: nothing in the request can choose the destination.
const APEX_ORIGIN = 'https://pokepedia.app';

/**
 * The path Astro would settle on with `trailingSlash: 'always'`, so that the
 * redirect lands there directly. wwwRedirect.test.ts compares it with Astro's.
 */
export function canonicalPath(pathname: string): string {
	// "/" and internal paths ("/_…", "/.…") are left alone, as Astro does.
	if (/^\/[_.]/.test(pathname)) return pathname;
	const path = pathname.replace(/\/{2,}$/, '/');
	if (path !== pathname) return path;
	const isFile = /\.[^/]+$/.test(path);
	return isFile || path.endsWith('/') ? path : `${path}/`;
}

/** The permanent redirect for a www request, or null for any other host. */
export function wwwRedirect(request: Request): Response | null {
	const { hostname, pathname, search } = new URL(request.url);
	if (!WWW_HOSTS.has(hostname)) return null;
	return new Response(null, {
		status: 301,
		headers: { location: `${APEX_ORIGIN}${canonicalPath(pathname)}${search}` },
	});
}
