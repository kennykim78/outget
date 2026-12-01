import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { readSeedDirRaw } from '../seed/read.js';
import type { Rec } from '../seed/common.js';
import { validateSeed } from '../seed/validate.js';

const base = readSeedDirRaw(fileURLToPath(new URL('../../seed/', import.meta.url))).raw;
const now = '2026-12-01';

function withOverride(key: string) {
  const raw = structuredClone(base);
  const animal = raw.animalTypes!.find((x) => (x as Rec).id === 'hamster-golden') as Rec;
  // JSON.parse preserves an own __proto__ key, just like an incoming seed file.
  animal.careOverrides = JSON.parse(JSON.stringify({ requirements: { wheel: { [key]: 'fixture' } } }));
  return raw;
}

describe('seed override allowlist: prototype keys', () => {
  it('keeps the unmodified seed valid', () => {
    expect(validateSeed(structuredClone(base), { now }).errors).toEqual([]);
  });

  it.each(Object.getOwnPropertyNames(Object.prototype))('rejects the JSON key %s with R03', (key) => {
    const result = validateSeed(withOverride(key), { now });
    expect(result.errors).toContainEqual(expect.objectContaining({
      rule: 'R03',
      id: 'hamster-golden',
      path: `careOverrides.requirements.wheel.${key}`,
    }));
  });

  it('still accepts a supported override', () => {
    const raw = withOverride('why');
    expect(validateSeed(raw, { now }).errors.filter((e) => e.rule === 'R03')).toEqual([]);
  });
});
