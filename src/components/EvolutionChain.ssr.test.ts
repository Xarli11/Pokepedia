import { describe, it, expect, vi, afterEach } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import EvolutionChain from './EvolutionChain.astro';

// Shaped like Alcremie's chain: many evolution details naming the same items.
const item = (id: number) => ({ name: `sweet-${id}`, url: `https://pokeapi.co/api/v2/item/${id}/` });
const species = (id: number, name: string) => ({ name, url: `https://pokeapi.co/api/v2/pokemon-species/${id}/` });
const details = [1, 2, 3, 1, 2, 3, 1, 2, 3].map((n) => ({ held_item: item(9000 + n), trigger: { name: 'spin' } }));
const chain = {
  chain: {
    species: species(868, 'milcery'),
    evolves_to: [{ species: species(869, 'alcremie'), evolution_details: details, evolves_to: [] }],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe('EvolutionChain upstream requests', () => {
  it('asks for each URL once per render, however often the chain names it', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      return new Response(JSON.stringify({ name: 'sweet', names: [{ name: 'Confite', language: { name: 'es' } }] }), { status: 200 });
    }));
    const container = await AstroContainer.create();
    const html = await container.renderToString(EvolutionChain, { props: { chain, lang: 'es' } });
    expect(html.match(/Confite/g)).toHaveLength(9);
    expect(calls).toHaveLength(3);
  });
});
