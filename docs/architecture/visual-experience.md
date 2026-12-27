# Visual experiences

Decorative layers on top of the existing pages: the random-Pokémon discovery,
five presentations of the Pokémon page artwork and animated connections in the
evolution chain. Nothing here carries information. The page is complete in the
server HTML without any of it.

## Technology

| Piece | Technique | Why |
| --- | --- | --- |
| Elemental chamber (default) | SVG + CSS, markup from the server | Visible without JavaScript, no runtime to download |
| Evolution connections | SVG built from the rendered chain | Vector lines that follow the real layout |
| Portal, holographic, combined chamber, discovery | Three.js, imported on demand | Real WebGL; nothing else needs it |

Three.js is used directly. TresJS would require adding Vue to an Astro site with
no framework islands, to drive a handful of self-contained scenes. No other
runtime dependency was added (`three`; `@types/three` for development).

## Where things live

```
src/visual/
  preferences.ts            stored choice (typed, validated, storage may be blocked)
  presentation.ts           Pokémon page client: selector, lifecycle, deferral
  presentationController.ts load / cancel / fall back / dispose (no DOM)
  mountPresentation.ts      lazy: one 3D scene behind the artwork
  simpleChamber.ts          default chamber markup
  motifs.ts, types.ts       the 18 type motifs and safe type handling
  evolution.ts              animated connections
  random.ts                 the random draw and the discovery card data
  discovery/                lazy dialog and its styles
  three/                    stage (renderer lifecycle) and scenes
src/components/visual/      ElementalChamber.astro, PresentationSelect.astro
```

## Loading

- A page view in the default configuration downloads **no** 3D code, on any route.
- `Layout.astro` imports the discovery dialog when the dice (or its mobile
  button) is pressed. Its styles travel inside that chunk.
- The evolution connections are a separate small chunk, fetched when the chain
  comes near the viewport.
- The Pokémon page imports a 3D presentation only when one is selected, after
  `load` and an idle callback. All scenes share one Three.js chunk (about
  136 kB gzipped; the build's ">500 kB" warning refers to it and is expected).

## Preference

`localStorage['pokepedia_presentation']`, one of `original`, `elemental`
(default), `portal`, `holographic`, `holo-elemental`. Anything else reads as the
default. If storage throws, the choice lasts for the visit. An inline script in
`<head>` sets `html[data-presentation]` before the first paint, and again on
every client-side navigation, so there is no flash and no layout shift. It never
touches URLs, canonical tags or the sitemap.

## Fallbacks

| Situation | Result |
| --- | --- |
| No JavaScript | Elemental chamber; the selector stays hidden |
| No WebGL2, chunk fails, scene throws, context lost | Elemental chamber, plus a short status message |
| Reduced motion | Chamber and connections stand still; 3D scenes render one frame; discovery shows the result directly, without Three.js |
| Discovery scene fails or WebGL missing | Static artwork with the same actions |
| Discovery dialog chunk fails | The dice navigates to a random Pokémon, as before |
| PokeAPI fails | Message and "Another Pokémon" to retry |

The artwork is always the server-rendered `<img>`. Page scenes never load it
again or draw over it.

## Scene lifecycle and resources

`three/stage.ts` owns each renderer: pixel ratio capped at 1.5, render loop
stopped off screen and in a hidden tab, context-loss reported to the caller.
On dispose it releases geometries, materials and textures, calls
`forceContextLoss()` and removes its canvas. The controller disposes the current
scene on every change and before each page swap, and disposes late arrivals
from a choice that is no longer current. There is at most one page canvas.

## Accessibility

- The selector is a labelled native `<select>`.
- Decorative layers are `aria-hidden` and never take pointer or keyboard input.
- The discovery is a native modal `<dialog>`: the background is inert, Escape
  and the close button work, focus returns to the control that opened it, and
  the result is announced once.
- Types are always written as text; colour and motif only repeat them.
- Evolution links and requirements are unchanged; focusing a branch dims the others.

## Random discovery

Same coverage as the previous dice: a National Dex number from 1 to 1025, never
the same one twice in a row. One `/pokemon/{id}` request per draw (through the
cached client); the localized name comes from the generated search index. No
list of its own, no species requests. A test fails if the catalog grows beyond
`DEX_SIZE`.

**Mobile access.** The header dice is hidden below `md` on purpose (guarded by
`mobile-overflow-regression.test.ts`, which is unchanged). On phones the
discovery is a button inside the global search dialog, which is reachable from
every page down to 320 px. Rejected: the header (squeezes the logo at 320 px),
the bottom bar (already five items), the home search field (a local filter by
design, see `home-search-scope.md`) and a permanent button row (adds height).
The cost: it takes two taps and is less visible than the desktop dice.

## Types and evolutions

`effectTypes()` keeps at most two known types and falls back to `normal`, so
forms, megas, regional variants or future data never break the chamber.

The chain keeps its markup, links and requirements. `EvolutionChain.astro` adds
`data-evo-*` attributes and colours each node from the already cached Showdown
dataset (a neutral grey if it is not there). No request is added.

## Provenance

The scenes, motifs, chamber, connection geometry and dialog styles were ported
from the maintainer's local prototype ("Pokepedia Visual Lab"), keeping only the
approved variants and none of its tooling. They are original code, drawn
procedurally: no third-party models, textures, sounds or images. The artwork is
the same official artwork URL the site already used.

## Performance

Lab figures, 2026-12-15, against `develop` 333988e: both builds on the local
Workers runtime, headless Chrome, 390×844, CPU ×4, no network throttling, median
of 9 interleaved runs. Budgets were written before measuring.

| Default configuration | Budget | Measured |
| --- | --- | --- |
| 3D code without activation | 0 | 0 |
| JS at load, Pokémon page (gzip) | ≤ 4 kB | +3.8 kB |
| JS at load, other pages | ≤ 1.5 kB | +1.4 kB |
| CSS, Pokémon page / others | ≤ 3 kB | +2.2 / +0.1 kB |
| HTML, Pokémon page (gzip) | ≤ 1.5 kB | +1.25 kB |
| HTML, other pages | ≤ 0.5 kB | +0.3 kB |
| PokeAPI or third-party requests | 0 new | 0 new |
| LCP | ≤ +100 ms | 0 to +16 ms |
| CLS | ≤ +0.01 | 0 |
| TBT | ≤ +50 ms | 0 to +5 ms |
| Main thread, chamber on screen and idle | ≤ +40 ms/s | +21 ms/s |

The connections chunk (1.2 kB) comes later, when the chain is approached.

Optional presentations (same page and machine, only when chosen):

| Presentation | Main thread | Draw calls per frame | First frame after choosing |
| --- | --- | --- | --- |
| Original | 4 ms/s | 0 | – |
| Elemental chamber | 25 ms/s | 0 | – |
| Portal | 54 ms/s | 21 | 167 ms |
| Holographic | 10 ms/s | 7 | 148 ms |
| Elemental holographic | 11 ms/s | 11 | 153 ms |

Frame interval stayed at 16.7 ms (median) in all five. First-frame times are
from localhost, so they exclude real download time (about 150 kB gzipped).

## Verified, and not

Automated: `src/visual/visual.test.ts`, `src/testing/visualExperience.ssr.test.ts`.
In a real browser against the built Worker (needs network, not in CI):
`scripts/visual-experience-check.mjs`.

Known limits:

- Not tested on a physical iPhone, iPad or Android device. Mobile results are
  Chrome emulation.
- Battery, temperature and GPU load were not measured.
- Performance figures are lab measurements, not field Core Web Vitals.
- Firefox was not tested: the test build fails to start on the maintainer's macOS.

## Turning it off

- One visitor: choose "Original".
- Site default: change `DEFAULT_PRESENTATION` to `'original'`.
- Discovery: make `initRandom` in `Layout.astro` navigate again and remove the
  mobile button.
- Everything: revert the merge commit. No data, URLs or stored content depend on
  it; a leftover `localStorage` key is harmless.
