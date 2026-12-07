const test = require('node:test');
const assert = require('node:assert');
const { isNewer } = require('../src/core/version');
test('isNewer compares semver with optional v prefix', () => {
  assert.strictEqual(isNewer('v0.2.0', '0.1.9'), true);
  assert.strictEqual(isNewer('0.1.0', '0.1.0'), false);
  assert.strictEqual(isNewer('0.10.0', '0.9.0'), true);
  assert.strictEqual(isNewer('garbage', '0.1.0'), false);
});
