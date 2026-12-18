import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Home rail and picker follow the seed order: the hamsters stay together.
describe('animal-types.json order', () => {
  it('lists every hamster next to the others, before the other animals', () => {
    const rows = JSON.parse(readFileSync(new URL('../../seed/animal-types.json', import.meta.url), 'utf8')) as { id: string }[];
    expect(rows.slice(0, 3).map((r) => r.id)).toEqual(['hamster-golden', 'hamster-dwarf', 'hamster-robo']);
  });
});
