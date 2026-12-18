/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { runAllToolTests } from '../src/server/testRunner.js';

const report = runAllToolTests();

for (const r of report.results) {
  test(`[${r.category}] ${r.name}`, () => {
    assert.equal(r.passed, true, r.error ?? 'Test failed');
  });
}
