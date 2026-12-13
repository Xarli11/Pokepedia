// Entry point of the Cloudflare Worker (astro.config.mjs → workerEntryPoint):
// the adapter's default one, plus the www redirect ahead of everything else.
import type { SSRManifest } from 'astro';
import { App } from 'astro/app';
import { handle } from '@astrojs/cloudflare/handler';
import { wwwRedirect } from './utils/wwwRedirect';

export function createExports(manifest: SSRManifest) {
	const app = new App(manifest);
	return {
		default: {
			async fetch(request: Parameters<typeof handle>[2], env: Parameters<typeof handle>[3], context: Parameters<typeof handle>[4]) {
				return wwwRedirect(request as unknown as Request) ?? handle(manifest, app, request, env, context);
			},
		},
	};
}
