export const TYPE_IDS = [
  'normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground',
  'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy',
] as const;

export type TypeId = (typeof TYPE_IDS)[number];

/**
 * The one or two types an effect can draw. Anything the effects don't know
 * ("stellar", "???", missing data) is ignored; with nothing left, normal.
 */
export function effectTypes(names: readonly (string | null | undefined)[]): TypeId[] {
  const known = names
    .map((n) => n?.toLowerCase())
    .filter((n): n is TypeId => (TYPE_IDS as readonly string[]).includes(n ?? ''));
  const unique = [...new Set(known)].slice(0, 2);
  return unique.length ? unique : ['normal'];
}
