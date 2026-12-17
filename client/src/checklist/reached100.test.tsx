// US-005 setup_100_reached from one shared place: completion outside L2 (set page 「이미 있어요」, L4) is reported at that moment,
//   exactly once (reached100At), and not on routes whose ws-data holds only part of the requirements. Synthetic fixtures.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setTrackerForTest, type Tracker } from '../events/track';
import { golden, pageOf, req } from '../test/fixtures';
import { Setup100Watcher } from './reached100';
import { readSetup, setOwnedCheck, setupKey } from './setupStore';
import { wsStorage } from '../lib/storage';

let calls: Array<[string, Record<string, unknown>]>;
const T0 = '2026-10-01T00:00:00.000Z';

beforeEach(() => {
  localStorage.clear();
  calls = [];
  const fake: Tracker = { track: (n, p) => void calls.push([n, p]), flush: () => undefined, dispose: () => undefined };
  setTrackerForTest(fake);
  // L3 answered, one of two REQUIRED already ✓.
  localStorage.setItem(
    setupKey(golden.id),
    JSON.stringify({ v: 3, firstTime: true, owned: [], answeredAt: T0, startedAt: T0, checks: { bedding: { source: 'UNKNOWN', at: T0 } }, uncheckedAt: {}, reached100At: null, updatedAt: T0 }),
  );
});

afterEach(() => {
  cleanup();
  setTrackerForTest(null);
});

const reqs = [req('bedding', 'REQUIRED'), req('wheel', 'REQUIRED'), req('toy', 'OPTIONAL')];
const reached = () => calls.filter(([n]) => n === 'setup_100_reached');

describe('Setup100Watcher', () => {
  it('last REQUIRED ✓ outside L2 → setup_100_reached once at that moment; un-check / re-check does not fire again', () => {
    render(<Setup100Watcher page={pageOf('SET_DETAIL', { requirements: reqs }, { typeId: golden.id })} typeId={golden.id} />);
    expect(reached()).toHaveLength(0);
    act(() => setOwnedCheck(golden.id, 'wheel', true, wsStorage));
    expect(reached()).toHaveLength(1);
    expect(reached()[0][1]).toMatchObject({ animalTypeId: golden.id });
    expect(readSetup(wsStorage, golden.id)?.reached100At).not.toBeNull();
    act(() => setOwnedCheck(golden.id, 'wheel', false, wsStorage));
    act(() => setOwnedCheck(golden.id, 'wheel', true, wsStorage));
    expect(reached()).toHaveLength(1);
  });

  it('partial ws-data route (SUPPLY_ITEM_TYPE) never judges completion', () => {
    render(<Setup100Watcher page={pageOf('SUPPLY_ITEM_TYPE', { requirements: [req('wheel', 'REQUIRED')] }, { typeId: golden.id })} typeId={golden.id} />);
    act(() => setOwnedCheck(golden.id, 'wheel', true, wsStorage));
    expect(reached()).toHaveLength(0);
  });

  it('before the L3 answer nothing is sent (numbers hidden before L3, decision d)', () => {
    localStorage.setItem(
      setupKey(golden.id),
      JSON.stringify({ v: 3, firstTime: null, owned: [], answeredAt: null, startedAt: T0, checks: { bedding: { source: 'UNKNOWN', at: T0 } }, uncheckedAt: {}, reached100At: null, updatedAt: T0 }),
    );
    render(<Setup100Watcher page={pageOf('SET_DETAIL', { requirements: reqs }, { typeId: golden.id })} typeId={golden.id} />);
    act(() => setOwnedCheck(golden.id, 'wheel', true, wsStorage));
    expect(reached()).toHaveLength(0);
  });
});
