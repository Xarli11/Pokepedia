// The site's random Pokémon: one National Dex number, one PokeAPI request (the
// same one the header button always made) and, for the name, the search index.
import type { SearchRow } from '../utils/searchTypes';
import { canonicalPokemonSlug, pagePath } from '../utils/seo';
import { formatName } from '../utils/pokemon';

export const DEX_SIZE = 1025;

export function randomDexId(random: () => number = Math.random, not?: number): number {
  const id = Math.floor(random() * DEX_SIZE) + 1;
  return id === not ? (id % DEX_SIZE) + 1 : id;
}

export interface RandomPokemonData {
  id: number;
  name: string;
  is_default?: boolean;
  species?: { name?: string };
  types?: { slot: number; type: { name: string } }[];
}

export interface Discovery {
  id: number;
  name: string;
  types: string[];
  artwork: string;
  href: string;
}

export function toDiscovery(lang: string, data: RandomPokemonData, rows: readonly SearchRow[] | null): Discovery {
  const slug = canonicalPokemonSlug(data);
  return {
    id: data.id,
    // Species rows carry the National Dex number; without the index, the slug reads well enough.
    name: rows?.find((r) => r[0] === 'p' && r[3] === data.id)?.[2] ?? formatName(slug),
    types: [...(data.types ?? [])].sort((a, b) => a.slot - b.slot).map((t) => t.type.name),
    artwork: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${data.id}.png`,
    href: pagePath(lang, 'pokemon', slug),
  };
}
