# Changelog

All notable changes to Pokepedia are documented in this file.

## [Unreleased]

### Added

- Animated random-Pokémon discovery: the dice opens a dialog that materializes
  the drawn Pokémon with its name, number and types, instead of jumping to it.
  On phones it is reached from the search dialog.
- Five presentations for the Pokémon page artwork, chosen with a selector and
  remembered in the browser: the elemental chamber (new default, CSS/SVG),
  original, and three optional Three.js scenes loaded only when selected.
- Animated, type-coloured connections in the evolution chain.
- Dependency: `three`. Details: `docs/architecture/visual-experience.md`.

- F6 Experiment 1 (pilot, 30 treatment species only): server-rendered
  "weaknesses and resistances" block on the Pokémon page, computed from a
  static modern (Gen VI+) type chart, plus matching title and description.
  Control and all other species are unchanged. Protocol:
  `docs/experiments/f6-matchups-pilot.md`.

### Fixed
- `www.pokepedia.app` answers a permanent redirect to `pokepedia.app` from the application itself, keeping path and query, in a single hop and before any rendering or upstream request. It no longer depends on a Cloudflare zone rule.
- A visitor leaving while a page was still loading could leave that page (and others sharing its data) hanging for later visitors served by the same Worker isolate. Pending PokeAPI and Showdown/Smogon requests are no longer shared between requests; only resolved data is. Evolution chains now de-duplicate their lookups within one render.

## [0.15.0] - 2026-09-28

Closes Phase 2 (the factual encyclopedia): entity relations, Game Context,
historical facts, move/ability mechanics, generated catalogs and search —
plus a full mobile-responsive audit and a Spanish-localization fix found
during final review. See sections below for the detailed, dated log of
each piece; summarized by area:

### Encyclopedia / entity expansion

- Complete factual Pokémon profiles (base experience, capture rate, base
  happiness, growth rate, EV yield, egg groups, gender ratio, egg cycles,
  baby/legendary/mythical classification, regional Pokédex numbers).
- Move and ability entity enrichment (target, ailment/stat-change effects,
  drain/recoil/healing/crit/flinch, hit/turn counts, MT/HM/TR availability,
  historical `past_values`, ability effect vs. flavor text distinction).
- Full Pokémon ↔ move learnset relations (every Pokémon that learns a
  move, by method and Game Context), generated offline from PokeAPI.
- Factual move flags (contact, sound, punch, bite, pulse, bullet, dance,
  slicing, wind, blocked-by-Protect) from Showdown's dataset.
- `Item --introducedIn--> Generation` relation from `item.game_indices`.
- Real historical Pokémon stat / EV-yield facts from PokeAPI's own
  `pokemon.past_stats` (e.g. Gen I's unified `special` stat).

### Game Context

- Persistent Game Context (`localStorage`), grouping PokeAPI version
  groups into game families and folding DLC/data revisions (Scarlet/
  Violet, Sword/Shield, Legends: Z-A) into one selectable context.
- Game Context-aware move filtering (learnsets, methods) on the move
  table, shared across the Pokémon page instead of re-derived per section.
- Regional Pokédex numbers contextualized by Game Context.

### Search / catalogs / data

- Global multi-entity search (Pokémon, moves, abilities, items, types,
  generations) in ES/EN from one compact, versioned per-language index.
- Generated, versioned ES/EN catalogs of moves, abilities, items and
  Pokémon, validated against PokeAPI's own counts.
- Generated move-learnset dataset (833 moves / 638k relations) and a
  machines dataset (2372 rows), both zero runtime PokeAPI cost.
- Generated move-flags dataset from Showdown, zero runtime cost.

### UX / mobile

- Full responsive audit across all 14 public templates and their shared
  components, at 320/360/375/390/414/430px portrait, two landscape smoke
  widths and a 1440px desktop regression check — 0 document horizontal
  overflow across the entire audited matrix (measured with real Chromium,
  not assumed).
- Mobile header hardened (compact wordmark, search/theme/language only;
  random-Pokémon and favorites moved to desktop, already covered by the
  mobile bottom nav); global search modal's keyboard-shortcut footer no
  longer clips on narrow screens (desktop-only now); native `<select>`s
  across the site can no longer size past their container; entity H1s
  (Pokémon, move, ability, item, and every catalog hub) scale down on
  mobile instead of a single desktop-sized `text-5xl`+ base; the
  comparator's stat-total row wraps instead of forcing document width;
  the evolution chain, `MovesTable` and Pokémon/item cards no longer keep
  desktop-only padding on mobile; bottom nav and the back-to-top button
  respect the iPhone home indicator via `env(safe-area-inset-bottom)`.

### Localization

- Spanish item pages (`/es/objetos/*`) no longer show an English effect
  as the primary visible content (even flagged as "original language")
  when a real Spanish flavor text or a localized factual summary is
  available; English is only ever the very last resort, never rendered
  on `/es/` pages.

### Technical cleanup

- 16 test files moved out of `src/pages/` (Astro was packaging each as a
  real route plus a shared ~654 KB `test.*.mjs` chunk); a clean build now
  produces zero `*test*` files under `dist/`.
- Gemini GitHub Actions automation (6 workflows, 5 slash commands)
  removed; CI is now only the project's own install/check/test/build and
  the Cloudflare Pages deploy check.
- Responsive regression guards added (`src/testing/mobile-overflow-regression.test.ts`).
- Tests: 863 → 895 passed, 2 skipped, 0 failed.

### Deferred by evidence

Investigated with live evidence, not built — not treated as missing
features: encounters/locations (large payloads, no Spanish translations
upstream for the relevant fields, keyed by `version` not `version_group`);
historical base-happiness/capture-rate/base-experience (no PokeAPI field
exists for any of the three); structured Mega/Gigamax/regional form
classification (needs one extra request per variety, not made yet);
`data:catalogs -- --check` intentionally kept out of CI (would make CI
depend on live PokeAPI/Showdown network); a future DLC move-data
re-verification pass. Full write-up in `docs/architecture/*` and `TODO.md`.

### Added

- **Fase 2F — Phase 2 closure (factual encyclopedia)**: audited every remaining Phase 2 candidate (encounters/locations/real availability, historical Pokémon facts, move flags, entity relations, forms/varieties classification) with live evidence before deciding what to build. Implemented: real historical stat/EV-yield changes from PokeAPI's own `pokemon.past_stats` (Gen I's unified `special` stat, etc. — a genuine, generation-scoped history, unlike `base_happiness`/`capture_rate`/`base_experience`, re-verified live to have none), rendered as a "Cambios históricos" section on the Pokémon page; curated factual move flags (contact, sound, punch, bite, pulse, bullet, dance, slicing, wind, blocked-by-Protect) from Showdown's `moves.json` (one request, matched to PokeAPI moves by id, 711 of 937 moves, 12.8 KB, zero runtime cost) — deliberately excluding Showdown's more battle-mechanic flags (mirror, metronome, snatch...) to keep the move page factual, not competitive analysis; an `Item --introducedIn--> Generation` relation from `item.game_indices` (already fetched, zero new requests). Investigated and explicitly deferred with evidence, not built: encounters/locations (payloads up to ~957 KB/Pokémon, zero Spanish translations for `location-area`/`encounter-method` in PokeAPI, encounters keyed by `version` not `version_group`); base-happiness/capture-rate/base-experience history (no PokeAPI field exists at all, re-confirmed live); structured Mega/Gigamax/regional form classification (real data exists on `pokemon-form`, but needs one extra request per variety not currently made); `data:catalogs:check` in CI (would make CI depend on live PokeAPI network, judged too fragile). Also closed: 16 test files that lived under `src/pages/` — Astro packaged every one as a real route plus a shared ~654 KB `test.*.mjs` chunk in the worker — moved to `src/testing/`; a clean build now produces zero `*test*` files under `dist/`. Tests 863 → 876. Full write-up: `docs/architecture/pokemon-entity.md` §8–§10, `docs/architecture/move-ability-entities.md` §3, `TODO.md`'s three-way Phase 2 closure split (completed / deferred by evidence / future product features).
- **Regional Pokédex numbers contextualized by Game Context**: the Pokémon page's regional Pokédex section now shows only the entries relevant to the selected Game Context (e.g. Pikachu on Sword/Shield shows Galar + the Isle of Armor DLC dex; on Scarlet/Violet, Paldea + Kitakami), plus `national` (the one dex PokeAPI itself has no per-game breakdown for — verified live against all 35 `/pokedex/{name}`, the only other empty case, `conquest-gallery`, was already excluded upstream and is not global). Reuses `MovesTable`'s existing selector — no second Game Context control — via a minimal DOM event (`pokepedia:game-context-change`) it broadcasts on every context resolution (SSR default, `localStorage` restore, manual change); the regional Pokédex section also independently resolves its own initial state from the same persisted value, so there's no load-order race between the two scripts. SSR renders the default context's entries directly (never "show everything, JS narrows it later"). "Total histórico" follows the same always-rendered, client-toggled pattern Fase 2D established for move learnsets. The Pokémon page now computes Game Context once and passes it to `MovesTable`, instead of each section deriving its own. 0 new PokeAPI requests. Deliberately does not claim Game Context availability means the Pokémon is obtainable/catchable in that game — that remains a distinct, unstarted investigation (encounters/locations). Tests 839 → 861. `docs/architecture/game-context.md` §12.
- Global search over every entity kind: Pokémon (name, Pokédex number, forms), moves, abilities, items, types and generations, in ES and EN, from one compact per-language index (`/search-index/{lang}.json/`, versioned by content hash, fetched once and lazily) instead of a server request per keystroke. Deterministic ranking (`src/utils/search.ts`), accent/case/hyphen-insensitive, each result labelled with its entity kind. The home search uses the same engine; its text narrows the Pokédex grid only when a card of that grid matches, so a move/ability/type query no longer shows "No se encontraron Pokémon" beside a correct result.
- Search history now stores any entity kind (`{type, slug, name, id}`); legacy Pokémon-only entries are still read. Analytics still records only `results` / `no_results`.
- Generated, versioned ES/EN catalogs of moves, abilities, items and Pokémon (`src/data/generated/`), built from PokeAPI by `npm run data:catalogs` (validated against the API's `count`, deduplicated, deterministic, fail on truncation) and checked against the live lists with `npm run data:catalogs:check`. Manual corrections go in `src/data/catalogOverrides.json`.
- `VERSION_GROUPS` metadata (chronology, ES/EN label, `defaultEligible`) and `sortVersionGroups`, `latestVersionGroup`, `defaultVersionGroup`, `versionGroupLabel` in `src/services/versionGroups.ts`; missing groups added (Colosseum, XD, Isle of Armor, Crown Tundra, Champions, Japanese originals). "Latest available" and "default context" are separate policies.
- `src/utils/ecosystem.ts`: single switch for a future PokeStudio link (none is rendered while it has no public URL).
- Tests 564 → 670 → 700.
- `docs/audits/encyclopedia-phase1.md`; `docs/DATA_SOURCES.md` sections on product boundaries, version groups, generated catalogs and the search index.
- **Move and ability mechanics, machines, relations**: `/movimientos/{slug}/` now shows target, ailment/stat-change effects (with probabilities), drain/recoil/healing/crit/flinch, hit/turn counts, a generation link, MT/HM/TR availability and historical `past_values` — all from fields already fetched or a new zero-runtime-cost generated dataset (`src/data/generated/machines.json`, 2372 rows from PokeAPI's `/machine` resource). `/habilidades/{slug}/` now distinguishes its mechanical effect from in-game flavor text (labelled honestly, PokeAPI's English effect preferred over Spanish flavor rather than silently swapping them), shows `effect_changes` as historical changes, a generation link, and fixes a real bug where the Pokémon-with-ability counter showed the capped card count as the total. Both pages' Pokémon lists now use the new lightweight `PokemonRelationList` instead of the full `PokemonCard` grid — no type pills, no Smogon tier badge (keeping competitive content off these factual pages) — which, despite the cap rising from 40 to 60, made the pages *smaller*: Earthquake 456.6→259.6 KB raw (−43%). Investigated and deliberately not built, documented in `docs/architecture/move-ability-entities.md`: move mechanical flags (contact/Protect/sound/...; PokeAPI doesn't expose them, Showdown does but wasn't integrated) and a per-Pokémon learn-method/level dataset (would need a much larger offline generation pass). Tests 739 → 786.
- **Pokémon factual profile**: the Pokémon page now shows base experience, capture rate, base happiness, growth rate, EV yield, egg groups, gender ratio, egg cycles, baby/legendary/mythical classification and non-national regional Pokédex numbers — all from `pokemon`/`pokemon-species` fields already fetched, no new PokeAPI request. `src/utils/pokemonFacts.ts` (normalization, `gender_rate`'s eighths-female semantics verified before assuming) and `src/services/pokedexes.ts` (all 35 PokeAPI pokedexes, real ES/EN names, `is_main_series` filters out Conquest/Champions). Tests 706 → 739. `docs/architecture/pokemon-entity.md`.
- **Move learnset relations**: `/movimientos/{slug}/` now shows every Pokémon that learns the move, by which method (level-up with its level, egg, tutor, MT/MO/TR, and the rarer single-game methods), in which Game Context — inverted offline from PokeAPI's `pokemon/{id}.moves` (there is no per-move endpoint with this detail), since fetching it live would mean ~1351 requests per page. `scripts/generate-catalogs.ts --only=move-learnsets` (opt-in, not part of the default catalog refresh) produced 833 moves / 638,321 relations / 7.6 MB raw (~0.71 MB gzip) across 834 files, one per move, from 1351 Pokémon; run twice back-to-back with byte-identical output (`npm run data:catalogs:check` is a lighter, count-only staleness check for this dataset — see `docs/architecture/move-learnset-relations.md` §2 — a full run is what actually validates the relations). The generator now also prunes any `learnsets/{move}.json` a fresh run no longer produces (and its manifest hash), so a move PokeAPI stops listing relations for can't linger as stale data forever. `src/services/moveLearnsets.ts` reads it at zero runtime PokeAPI cost (`import.meta.glob`); pokemonId → slug/name resolves through the existing Pokémon catalog, also zero extra requests. Context and method switching happen client-side from one compact payload, reusing the Game Context selector and its `localStorage` persistence from Fase 2. The move page's empty state ("no Pokémon learn this move via this method in this game") now server-renders directly instead of only appearing after client JS runs. Fixed two bugs found during PR review + Cloudflare Preview validation: the method filter's options were computed once from the SSR default Game Context and never recomputed on a context switch, so a method that only exists in an older context (e.g. Outrage's Tutor relations, absent from Scarlet/Violet but present in Platinum) could never be selected after switching to that context — the selector now rebuilds its options (in a deterministic, `LEARN_METHOD_ORDER`-based order) and resets to "all" on every context change, hiding itself when the current context has only one method; and "Total histórico" was an SSR-conditional element that couldn't react to a context/method change at all — it's now always present, client-toggled, and shown only with no method filter active (so it never reads as if it were scoped to a filtered method). The generator now also prunes any `learnsets/{move}.json` a fresh run no longer produces, and drops its hash from the manifest, instead of leaving stale files for `import.meta.glob` to keep discovering forever. Tests 805 → 839. `docs/architecture/move-learnset-relations.md`.
- **Game Context** (`src/services/gameContext.ts`): groups PokeAPI version groups into game families on top of `VERSION_GROUPS` — Scarlet/Violet, Sword/Shield and Legends: Z-A each fold their DLC (Teal Mask/Indigo Disk, Isle of Armor/Crown Tundra, Mega Dimension) into one selectable context instead of three. Classifies each context `main-series` / `spin-off` / `battle` and resolves the default the same way `defaultVersionGroup` already did (most recent main-series context; spin-offs/battle never displace it), now also resolving the most recent *revision* within that context. `src/utils/gameContextStorage.ts` persists the chosen context across Pokémon pages (`localStorage`, resolved client-side after SSR renders the server default). `MovesTable`'s selector now lists Game Contexts, not raw version groups; switching one tracks a `game_context_change` analytics event. Live PokeAPI data checked before implementing: no DLC version group currently appears in any Pokémon's `moves[].version_group_details` (documented in `docs/architecture/game-context.md`).

### Changed

- The Pokémon `MovesTable` opens on the most recent main-series version group the Pokémon has (Garchomp: Scarlet/Violet) instead of the alphabetically last one (`x-y`). Spin-offs and DLC such as Champions stay in the selector but are never the default (unless nothing else exists). Groups are listed newest first and labelled in the page language (they were Spanish-only).
- Pokepedia is presented as the encyclopedia, not a strategy tool: home tagline and default title/description, Pokémon page title and description (`X: Stats, Movimientos y Habilidades`), JSON-LD, default and type OG cards, sources page. `<meta name="keywords">` removed (no dependency).
- `CompetitiveSets` (sets, ability blurbs, Smogon strategy link, client `pokedex.json` fallback) became `SmogonTier`: the attributed Smogon tier only, rendered on the server with no client script. The Smogon *sets* request is gone from the Pokémon page.
- **The Pokédex home search box (`/[lang]/`) is now a local filter, not a second global search.** It previously also showed a multi-entity dropdown from the global search index, disagreeing with the grid below it (e.g. a Garchomp dropdown result while the Kanto grid stayed unfiltered). That dropdown is removed; the box now only filters the currently rendered generation/favorites grid — honestly, including down to zero results — with a region-aware placeholder ("Search Pokémon in Kanto...") and empty state ("No results for 'X' in Kanto."). The header's own global search (`Layout.astro`) is unaffected and remains the only global-entity search surface. This also removes the Fase 1 debt where Enter could navigate to a stale/hidden suggestion link — the mechanism that caused it no longer exists. See `docs/architecture/home-search-scope.md`.
- Regional Pokédex names on the Pokémon page no longer render visually truncated ("Sinnoh Ori...", "Ciudad L..."); the species category (`genera`, e.g. "Pokémon Mach") is now labelled "Category: ..." instead of shown bare.
- **Fixed (post-review) an i18n bug the above search change surfaced**: Generation 5's region ("Teselia" in Spanish, "Unova" in English) is now genuinely bilingual — `GENERATIONS.region` in `src/services/pokeapi.ts` is `{es, en}`, read through one `generationRegionLabel(genKey, lang)` function everywhere a region name is shown (home page pills and search placeholder, the generation landing page, the generations hub, the generation OG image, the global search index). Previously a single ES-only string leaked "Teselia" onto English pages in most of those places; a first fix patched only the new search placeholder, missing the pill next to it.
- `/movimientos/`, `/habilidades/` and `/objetos/` server-render their primary fields (moves: name, type, category, priority, power, accuracy, PP; abilities: name, description; items: name, category, description, sprite presence). No browser request to PokeAPI, no skeletons, no IntersectionObserver; filters and suggestions read the rendered rows and ignore accents; the item category filter works instantly. Initial HTML: moves 0.30 → 0.39 MB, abilities 0.52 → 0.20 MB, items 0.96 → 0.94 MB (gzip 24 → 33, 20 → 23, 64 → 84 KB).

### Not changed

- URLs, `pagePath()`, canonical, hreflang, trailing slash, the sitemap (8436 URLs), the item indexation policy, status codes, error pages.

## [0.14.0] - 2026-09-26

### Added

- One generic PokeAPI catalog loader (`getCompleteResourceList`): a single request verified against the API's own `count`, completed via `next`, deduplicated, and rejected if incomplete. Used by items, moves, abilities, species and forms.
- Central upstream layer (`src/services/upstream.ts`): per-provider timeouts and structured JSON logs for upstream errors, retries, slow calls and stale serves, plus one log line per 503/500 page.
- In-flight de-duplication of identical PokeAPI requests, one bounded retry for fast transient faults (network errors, HTTP 5xx; never timeouts, 429, 404 or invalid JSON), stale-on-error from the last valid copy, and an LRU-bounded per-isolate cache.
- Showdown / Smogon dataset cache: validated in-memory copy plus the Cloudflare Cache API where available. A dataset's real origin time (`cachedAt`) is preserved across edge and memory, and no copy older than 7 days is ever served, even if the origin is down.
- Compact payload for the Pokémon `MovesTable` (`src/utils/movesPayload.ts`): only (move, level, method) per version group; names, URLs and labels are rebuilt by the same function the server uses for its rows.
- Pokémon cards for learned-by / held-by / has-ability lists built from the cached Showdown pokedex when it is already available (no `pokemon/{id}` requests), with server-rendered tier badges; unchanged PokeAPI behaviour on a cold instance.
- Tests for catalogs, the fetch layer, dataset cache ages, cards, the MovesTable payload, index HTML weight, per-page fetch budgets, an upstream fault-injection matrix (timeout, network error, 429, 500, 503, invalid JSON × required / optional / primary dependencies) and the sitemap (396 → 564).
- `docs/audits/seo-phase5-crawl-performance.md`.

### Changed

- `/es|en/objetos/` initial HTML 5.61 MB → 0.96 MB and `/es|en/movimientos/` 1.38 MB → 0.30 MB, keeping one real `<a href>` per entity (2222 items, 937 moves per language): card and row styling moved to one stylesheet, no per-card fallback SVG, inline `onerror` or per-row URL attributes.
- Pokémon pages: hidden move dataset 290–509 KB → 10–17 KB; initial HTML 455–641 KB → 143–165 KB for the measured pages.
- Pokémon page loads Showdown, ability catalog, evolution chain, forms and Smogon concurrently instead of in sequence; previous/next navigation now comes from the cached species list (no two full `pokemon/{id}` requests). The evolution chain and its item/location names are cached and time-limited.
- Item and sitemap catalogs use one request instead of two.
- Timeouts: Smogon sets 8 s → 5 s; WikiDex and the evolution chain, previously unbounded, are bounded.

### Fixed

- The sitemap no longer answers a partial 200 when one entity family fails to load: it answers 503 with `Retry-After` and `no-store`. Its 8436 URLs are unchanged.
- Moves, abilities and species catalogs no longer use hard-coded `limit=1000` / `500` / `1025` / `2000` caps that would truncate them as the API grows.
- Tier badge lookup key stripped digits (`porygon2`).
- A settled in-flight entry could pin a Showdown/Smogon result after an edge-fresh return.

## [0.13.0] - 2026-09-25

### Added

- Complete loading of the PokeAPI item catalog (2222 unique slugs), using the API's own `count`.
- Explicit item indexation policy (`src/utils/itemSeo.ts`) with placeholder detection, and a committed manifest of `noindex,follow` items (`npm run data:items-seo`, `-- --check` detects staleness) shared by the item pages and the sitemap.
- Own title, meta description and visible factual sentence for item pages: real text in the page language, else a factual ES/EN fallback built only from explicit fields.
- Item → Move for TM / TR / HM: the move of the most recent game, shown with that game, linking its move page.
- Tera Shard → Type link.
- Tests for the catalog, the policy, placeholders, metadata, machines, the manifest, the sitemap and item pages (297 → 396).

### Fixed

- `getAllItems()` used `limit=2000` and truncated the catalog: 223 items were missing from the sitemap and the items index.
- Spanish item pages no longer use English text as their meta description (950 pages before).
- Placeholder texts (`[VAR (0000)]`, `XXX new effect for …`, `Unknown.`, dash-only) are no longer shown as descriptions or in meta.
- TM / TR / HM pages used the oldest machine (`machines[0]`), which named a different move than the current games for most TMs.
- Machine titles no longer name a move: 160 of 230 TMs teach different moves in different games.
- The held-by counter on item pages shows the real total and how many are displayed.
- A slug listed twice by PokeAPI (`roseli-berry`) no longer yields a duplicated URL.

### Changed

- Sitemap 8740 → 8436 URLs; item URLs 4000 → 3696.
- Indexable items: 2000 → 1848 per language; 374 per language are `noindex,follow` and left out of the sitemap.
- The items index now covers all 2222 unique slugs, with real anchors.

### Noindex policy

`noindex,follow` pages remain accessible in Pokepedia (200, self canonical, linked from the index): noindex is not a removal of the product entity, and robots.txt does not block them.

- 300 `dynamax-crystal-*`: system data (internal `★` names, one identical `[VAR (0000)]` text, no sprite, attributes or relations).
- 6 internal bag-UI pockets of the `unused` category (Battle Pocket, Candy Jar, Medicine Pocket, Catching Pocket, Power-Up Pocket, Pokémon Box): blank or dash-only text, no sprite.
- 68 game-specific variants that share their exact ES+EN name with an indexable primary (`laultra-ball` → `ultra-ball`, `firium-z--held` ↔ `firium-z--bag`…). They keep their own data and are not 1:1 equivalents, so they are not redirected: 200, `noindex,follow`, self canonical.

### Kept indexable / to improve

tm-materials (222), picnic (81), sandwich ingredients (59), Tera Shards (18), Data Cards (27), TMs, TRs and HMs, and the other families, including entities for which PokeAPI has few fields: a real entity with a distinct, specific name is not hidden for lack of data.

### Known limits

- `/objetos/` HTML is about 5.6 MB.
- The manifest is a snapshot of PokeAPI data; regenerate it when the data changes.
- Some indexable items are still very thin (name and category only).
- `getAllMoves` and `getAllAbilities` still use fixed limits; they do not truncate today.
- Search Console has not yet validated any SEO impact; no traffic, indexing or crawled-not-indexed improvement is claimed. Performance and Phase 5 work are not part of this release. See `docs/audits/seo-phase4-item-indexation.md`.

## [0.12.0] - 2026-09-25

### Added

- Real, canonical `<a href>` links in the initial HTML from each moves index (`/es/movimientos/`, `/en/movimientos/`) to all 937 move pages of that language.
- Server-rendered move rows in the Pokémon moves table (initial version: level, method, version, name and link), so the Pokémon → move relation exists without JavaScript.
- Own title, meta description and visible description for every move page.
- Factual ES/EN fallback description, built only from explicit data (type, category, power, accuracy, PP, priority), for moves without real localized text.
- Move → Type relation: the type badge on a move page links to the Pokepedia type page.
- Resolution of Showdown ability names to real PokeAPI slugs (`Mind's Eye` → `minds-eye`).
- Tests for move crawlability, move metadata, ability slug resolution and the ability catalog being unavailable (251 → 297 tests).

### Fixed

- The moves index no longer depends on `onclick` for discovery: the name of every move is a real link.
- Move pages no longer share the generic Layout meta description (937 pages per language did).
- A Spanish move page no longer falls back to English text when it has no Spanish description; it uses the Spanish factual sentence.
- Placeholders such as "Dummy data" and "This move can't be used…" are no longer used as descriptions.
- The learned-by counter on move pages shows the real total instead of the number of capped cards.
- `Mind's Eye` and other Showdown abilities (`Dragon's Maw`, `As One (…)`, `Embody Aspect (…)`) no longer generate internal links that 404 (11 → 0).
- If the PokeAPI ability catalog is unavailable, an ability is shown without a link instead of an invented slug.

### Known limits / not claimed

- Link text in the server-rendered index and moves table is the formatted English slug until client hydration localizes it.
- Pokémon page HTML is 39–94 KB larger because of the server-rendered move rows; not optimized here.
- This release does not address item indexing, global "Crawled — currently not indexed" or "Discovered — currently not indexed", 5xx, performance, hidden JSON, favorite hearts, Gemini, or Search Console recovery. Search Console effects are unmeasured; see `docs/audits/seo-phase3-movement-crawlability.md`.

## [0.11.0] - 2026-09-25

### Added

- Added an explicit error model that distinguishes a missing primary entity, a missing required dependency, a temporary upstream (PokeAPI) failure, and an unexpected internal error.
- Added real 404 and 500 pages: `noindex` and with no external data dependencies.
- Added tests for entity routing, HTTP status codes, canonicalization, and favorites.

### Fixed

- Missing entities now return a real 404 instead of redirecting to the listing page.
- Temporary PokeAPI failures (timeouts, network errors, 5xx) now return 503 with `Retry-After` instead of looking like the page doesn't exist.
- Unexpected internal errors now correctly end in a 500.
- Fixed a case where Astro could turn internal crashes into 404s, because its `/500/` error route matched `/[lang]/`.
- Favorites now work with canonical species slugs such as `basculin`, `deoxys`, and `zygarde`.
- Legacy favorites saved under a default-form slug now resolve and are migrated to the canonical slug.
- Deduplicated legacy and canonical favorite entries during migration so the favorites view renders each Pokémon only once on the first load.

### Changed

- The 37 duplicate default Pokémon forms now 301-redirect to their official species URL, consolidating 74 duplicate ES/EN URLs.
- Numeric entity IDs now redirect to their canonical slugs.
- Case variants now redirect to the lowercase slug.
- Generation parameters are normalized (e.g. `/02/` → `/2/`).
- Internal links now use the canonical species URLs.
- The sitemap now lists species URLs instead of default-form URLs.
- Final HTTP semantics:
  - primary entity missing → 404;
  - required dependency missing → 503;
  - optional enrichment missing → the page returns 200 with only that section degraded;
  - unexpected internal error → 500.

## [0.10.1] - 2026-09-25

### Added

- Added `pagePath()`, a single helper that builds every internal page URL (links, redirects, and client-side navigation).
- Added anti-regression tests that fail if any server-rendered internal link lacks a trailing slash, contains a double slash, or has an unresolved locale.

### Fixed

- Normalized all internal links to the trailing-slash URL convention, removing links that previously required a redirect to reach the page.
- Unsupported locales (e.g. `/xx/`, `/fr/movimientos/`) now return 404 instead of rendering a broken page.

### Changed

- Aligned internal navigation, breadcrumbs, and redirect targets with the existing canonical, hreflang, and sitemap URLs.

## [0.10.0] - 2026-08-30

### Added

- Added dynamic 1200×630 Open Graph social cards for home, Pokémon, type, and generation pages.
- Added localized Spanish and English social cards with self-hosted metadata URLs.
- Added Cloudflare-edge caching and robust artwork/render fallbacks for social previews.

### Fixed

- Replaced incorrect square/default social images and externally hosted Pokémon artwork as final `og:image`.
- Corrected Open Graph image dimensions and added accurate image alt/type metadata.

### Changed

- Versioned social-card URLs under `/og/v1/` for safe long-term immutable caching.
