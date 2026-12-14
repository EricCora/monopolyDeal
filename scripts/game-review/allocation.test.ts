import { expect, it } from 'vitest';
import { allocation } from './allocation';

it.each(['classic', 'no_mercy'] as const)('varies %s sampling across visible hands, not just across worlds', variant => {
  // Same public hand => reproducible worlds. Different hands must not keep
  // landing on the same over-represented ranks in the canonical catalog.
  expect(allocation(variant, 128, 24).maxError).toBeLessThan(0.04);
});
