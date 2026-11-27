/**
 * severity.test.js — Tests for macOS & Windows log severity mapping.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

process.env.BACKEND_URL = 'http://localhost:5001';
process.env.AGENT_API_KEY = 'test-key';
process.env.MACHINE_ID = 'test-node';

const { mapMacOSLevel, parseNdjsonLine } = require('../collectors/macosLogs');
const { mapWindowsLevel } = require('../collectors/windowsEvents');

describe('Agent Log Severity Mapping & Streaming Parser', () => {
  it('maps macOS fault, error, default, info, and debug levels accurately', () => {
    assert.equal(mapMacOSLevel('fault'), 'CRITICAL');
    assert.equal(mapMacOSLevel('error'), 'ERROR');
    assert.equal(mapMacOSLevel('default', 'Normal system activity'), 'INFO');
    assert.equal(mapMacOSLevel('info', 'Service started'), 'INFO');
    assert.equal(mapMacOSLevel('debug', 'Trace payload'), 'DEBUG');
    assert.equal(mapMacOSLevel('default', 'Warning: cache near capacity'), 'WARNING');
  });

  it('parses macOS NDJSON stream lines with subsystem, category, processID, and deduplication', () => {
    const line = JSON.stringify({
      timestamp: '2026-11-27 10:00:00.123456+0530',
      subsystem: 'com.apple.kernel',
      category: 'disk',
      processID: 42,
      messageType: 'Default',
      eventMessage: 'APFS container health verified',
    });

    const parsed = parseNdjsonLine(line);
    assert.ok(parsed);
    assert.equal(parsed.source, 'macos');
    assert.equal(parsed.severity, 'INFO');
    assert.equal(parsed.originalSeverity, 'Default');
    assert.equal(parsed.eventId, '42');
    assert.equal(parsed.metadata.subsystem, 'com.apple.kernel');

    // Duplicate line within same stream session is deduplicated
    assert.equal(parseNdjsonLine(line), null);
  });

  it('maps Windows Critical, Error, Warning, Information, Verbose, and unknown levels accurately', () => {
    assert.equal(mapWindowsLevel('Critical', 1), 'CRITICAL');
    assert.equal(mapWindowsLevel('Error', 2), 'ERROR');
    assert.equal(mapWindowsLevel('Warning', 3), 'WARNING');
    assert.equal(mapWindowsLevel('Information', 4), 'INFO');
    assert.equal(mapWindowsLevel('Verbose', 5), 'DEBUG');
    assert.equal(mapWindowsLevel('', 99), 'INFO');
    assert.equal(mapWindowsLevel('UnknownLevel', null), 'INFO');
  });
});
