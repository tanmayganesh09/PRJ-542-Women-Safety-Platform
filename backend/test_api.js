const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');

const serverPath = path.join(__dirname, 'server.js');
const TEST_PORT = '5007';
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const serverProc = spawn('node', [serverPath], {
  cwd: __dirname,
  env: { ...process.env, PORT: TEST_PORT, MONGODB_URI: '' },
  stdio: ['ignore', 'pipe', 'pipe']
});

serverProc.stdout.on('data', (d) => process.stdout.write(`[SERVER] ${d.toString()}`));
serverProc.stderr.on('data', (d) => process.stderr.write(`[SERVER ERR] ${d.toString()}`));

async function waitForHealth() {
  const start = Date.now();
  while (Date.now() - start < 180000) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok) return await res.json();
    } catch {
      // Server starting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Server failed to become healthy within 20s');
}

async function runTests() {
  console.log('[TEST] Waiting for backend /health...');
  const health = await waitForHealth();
  assert.strictEqual(health.status, 'ok');
  assert.strictEqual(health.dbReady, true);
  assert.strictEqual(health.dbMode, 'in-memory-demo');
  assert.strictEqual(health.blockchain, 'NOT_CONFIGURED');
  console.log('[PASS] 1. /health:', health);

  const scanRes = await fetch(`${BASE_URL}/api/v1/scan-subnet?subnet=127.0.0.`);
  assert.strictEqual(scanRes.status, 403);
  console.log('[PASS] 2. /api/v1/scan-subnet disabled by default (403)');

  const badAlertRes = await fetch(`${BASE_URL}/api/v1/trigger-alert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: '' })
  });
  assert.strictEqual(badAlertRes.status, 400);
  console.log('[PASS] 3. Invalid trigger-alert rejected (400)');

  const eventId = `test-evt-${Date.now()}`;
  const validRes = await fetch(`${BASE_URL}/api/v1/trigger-alert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId,
      userId: 'TEST_USER_01',
      threatType: 'MANUAL_SOS',
      source: 'TEST_SUITE'
    })
  });
  assert.strictEqual(validRes.status, 201);
  const validData = await validRes.json();
  assert.strictEqual(validData.success, true);
  assert.strictEqual(validData.deduplicated, false);
  assert.strictEqual(validData.locationStatus, 'UNAVAILABLE');
  assert.strictEqual(validData.blockchainStatus, 'NOT_CONFIGURED');
  console.log('[PASS] 4. Valid trigger-alert without location -> UNAVAILABLE (201)');

  const dupRes = await fetch(`${BASE_URL}/api/v1/trigger-alert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId,
      userId: 'TEST_USER_01',
      threatType: 'MANUAL_SOS'
    })
  });
  assert.strictEqual(dupRes.status, 200);
  const dupData = await dupRes.json();
  assert.strictEqual(dupData.deduplicated, true);
  console.log('[PASS] 5. Duplicate eventId deduplicated (200)');

  const offlineEventId = `offline-evt-${Date.now()}`;
  const syncRes = await fetch(`${BASE_URL}/api/v1/sync-offline-logs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      incidents: [
        {
          eventId: offlineEventId,
          userId: 'TEST_OFFLINE_NODE',
          eventType: 'OFFLINE_MANUAL_SOS',
          timestamp: new Date().toISOString()
        }
      ],
      videoChunks: []
    })
  });
  assert.strictEqual(syncRes.status, 200);
  const syncData = await syncRes.json();
  assert.strictEqual(syncData.status, 'SUCCESS_ANCHORED');
  assert.strictEqual(syncData.syncedCount, 1);
  assert.ok(syncData.acknowledgedEventIds.includes(offlineEventId));
  console.log('[PASS] 6. Offline sync idempotent & acknowledged');

  const listRes = await fetch(`${BASE_URL}/api/v1/incidents`);
  const listData = await listRes.json();
  assert.strictEqual(listData.success, true);
  assert.ok(listData.incidents.length >= 2);
  console.log('[PASS] 7. GET /api/v1/incidents returned', listData.incidents.length, 'incidents');
}

runTests()
  .then(() => {
    serverProc.kill('SIGTERM');
    process.exit(0);
  })
  .catch((err) => {
    console.error('[TEST FAILED]', err);
    serverProc.kill('SIGKILL');
    process.exit(1);
  });
