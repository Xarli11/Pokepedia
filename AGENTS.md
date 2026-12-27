# Pokepedia

Enciclopedia Pokémon técnica en español e inglés, para entrenadores competitivos: 1025 especies más formas especiales, con datos de PokeAPI y Pokémon Showdown/Smogon. Prioridades: SSR rápido y SEO en Cloudflare Edge.

Fuera de alcance: calculadora de efectividades (PokeTypes), Team Builder (PokeStudio), contenido competitivo propio, blog y páginas SEO artificiales.

## Entorno y comandos
- Astro 5 (SSR), Tailwind CSS v4, TypeScript estricto y Cloudflare Workers. La CI usa Node 22 y `npm ci`.
- `npm run dev`: servidor de desarrollo con `platformProxy` de Cloudflare.
- `npm run preview`: vista local del build.
- Antes de terminar, lo mismo que la CI: `npm run check`, `npm test`, `npm run build` y `node scripts/workerd-redirect-check.mjs` (necesita el build). El build no valida los tipos.
- En Windows, las pruebas requieren un checkout con finales de línea LF: con `core.autocrlf=true` fallan los hashes de catálogos y las que leen código fuente.
- `npm run data:catalogs:check`: compara los catálogos con los datos en vivo; puede dar `STALE` si cambió la fuente.

## Restricciones críticas
- **Sin generación estática:** `output: 'server'`, sin `getStaticPaths`.
- **Compatible con Cloudflare:** sin APIs exclusivas de Node.js en ejecución. `AbortSignal.timeout()` para los límites de `fetch`.
- **Sin `<Image>` de Astro:** el servicio de imágenes es `noop`. Usa `<img>` con sprites raw de GitHub o el CDN de PokeAPI.
- **Barra final obligatoria** (`trailingSlash: 'always'`) en todos los `href` internos.
- **Idioma en la ruta:** las páginas viven en `src/pages/[lang]/` (`es` o `en`) y todo enlace interno a ellas lleva el prefijo. `src/middleware.ts` redirige `/` según `Accept-Language`.
- **Tema:** clase `dark` en `<html>`. El script inline de `Layout.astro` la aplica en `astro:before-swap` y `astro:after-swap` para evitar destellos; no lo rompas.
- **Scripts de cliente:** leen el idioma de `data-lang` en `#layout-data`, para que funcionen tras una View Transition.
- **Sin base de datos ni dependencias externas de i18n.**

## Datos y traducciones
- `src/services/smogon.ts`: Showdown es la fuente de verdad para tipos, habilidades, stats y tier. Si falla, devuelve `null` y no bloquea el render.
- `src/services/pokeapi.ts`: `getPokemonByName` prueba nombre directo, especie y nombre base sin sufijo. Si falta la descripción en español, recurre a WikiDex.
- `SPANISH_PATCHES` (`pokeapi.ts`): único sitio para datos que faltan en español. No añadas condicionales en las páginas.
- `src/utils/pokemon.ts`: `uiTranslations` (toda clave nueva, en los **dos** idiomas), `getPoketypesName` (amplíalo para formas nuevas) y `getItemSuperCategory`.
- Procedencia y generación de datos: `docs/DATA_SOURCES.md`.

## Git
- `main`: producción, solo código estable y tags de versión. `develop`: integración.
- `feature/*` y `fix/*` salen de `develop`; `hotfix/*`, de `main`.
- Versiones: `release/[versión]` desde `develop`, merge a `main` y tag. El merge de una feature a `develop` y cada paso de la versión requieren confirmación.
- Commits locales: solo si los autoriza la tarea. Si no, da los comandos listos para ejecutar, con el mensaje incluido.

## Dónde está cada cosa
- Tareas: Linear, equipo Engineering (ENG), proyecto «Pokepedia». `TODO.md` conserva el historial y lo aplazado: no añadas tareas ahí.
- Historial técnico: `BITACORA.md`. Añade una entrada solo por hito o decisión.
- Arquitectura: `docs/architecture/`. Auditorías: `docs/audits/`. Experimentos: `docs/experiments/`.
