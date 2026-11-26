/**
 * metrics.test.js — Agent tests for cross-platform disk volume filtering & classification.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

process.env.BACKEND_URL = 'http://localhost:5001';
process.env.AGENT_API_KEY = 'test-key';
process.env.MACHINE_ID = 'mac-primary-node';

const { filterAndClassifyDisks } = require('../collectors/metrics');

describe('Agent Disk Volume Filtering & Classification', () => {
  it('filters synthetic macOS APFS utility mounts and preserves /, /System/Volumes/Data, and /Volumes/*', () => {
    const rawMacDrives = [
      { fs: '/dev/disk3s1s1', mount: '/', type: 'HFS', size: 245107195904, used: 13721600000, available: 27525120000, use: 33.27 },
      { fs: '/dev/disk3s6', mount: '/System/Volumes/VM', type: 'HFS', size: 245107195904, used: 3219456000, available: 27525120000, use: 10.47 },
      { fs: '/dev/disk3s2', mount: '/System/Volumes/Preboot', type: 'HFS', size: 245107195904, used: 9707520000, available: 27525120000, use: 26.07 },
      { fs: '/dev/disk3s4', mount: '/System/Volumes/Update', type: 'HFS', size: 245107195904, used: 27402240, available: 27525120000, use: 0.1 },
      { fs: '/dev/disk1s2', mount: '/System/Volumes/xarts', type: 'HFS', size: 524288000, used: 6307840, available: 503808000, use: 1.24 },
      { fs: '/dev/disk1s1', mount: '/System/Volumes/iSCPreboot', type: 'HFS', size: 524288000, used: 6266880, available: 503808000, use: 1.23 },
      { fs: '/dev/disk1s3', mount: '/System/Volumes/Hardware', type: 'HFS', size: 524288000, used: 1236992, available: 503808000, use: 0.24 },
      { fs: '/dev/disk3s5', mount: '/System/Volumes/Data', type: 'HFS', size: 245107195904, used: 188825600000, available: 27525120000, use: 87.28 },
      { fs: '/dev/disk3s3', mount: '/Volumes/Recovery', type: 'HFS', size: 245107195904, used: 217582075904, available: 27525120000, use: 88.77 },
      { fs: '/dev/disk4s1', mount: '/Volumes/ExternalSSD', type: 'APFS', size: 500000000000, used: 100000000000, available: 400000000000, use: 20.0 },
    ];

    const filtered = filterAndClassifyDisks(rawMacDrives, 'darwin');
    assert.equal(filtered.length, 3);
    assert.deepEqual(filtered.map((d) => d.mount), ['/', '/System/Volumes/Data', '/Volumes/ExternalSSD']);
    assert.equal(filtered[0].role, 'system');
    assert.equal(filtered[1].role, 'data');
    assert.equal(filtered[1].usePercent, 87.3);
    assert.equal(filtered[2].role, 'external');
  });

  it('classifies Windows drives properly', () => {
    const rawWin = [
      { fs: 'C:', mount: 'C:', type: 'NTFS', size: 500e9, used: 250e9, available: 250e9, use: 50 },
      { fs: 'D:', mount: 'D:', type: 'NTFS', size: 1000e9, used: 900e9, available: 100e9, use: 90 },
    ];
    const filtered = filterAndClassifyDisks(rawWin, 'win32');
    assert.equal(filtered.length, 2);
    assert.equal(filtered[0].role, 'system');
    assert.equal(filtered[1].role, 'data');
  });
});
