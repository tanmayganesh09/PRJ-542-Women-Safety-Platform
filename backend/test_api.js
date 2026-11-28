// Standalone integration test for PRJ 542 backend endpoints
const { spawn } = require('child_process');
const path = require('path');

const serverPath = path.join(__dirname, 'server.js');
console.log('[TEST] Starting backend server process...');

const serverProc = spawn('node', [serverPath], {
  cwd: __dirname,
  env: { ...process.env, PORT: '5007' }, // Use 5007 to avoid any port conflicts
  stdio: ['ignore', 'pipe', 'pipe']
});

let serverStarted = false;

serverProc.stdout.on('data', (d) => {
  const line = d.toString();
  process.stdout.write(`[SERVER] ${line}`);
  if (line.includes('running on port 5007') || line.includes('In-Memory MongoDB online')) {
    serverStarted = true;
  }
});

serverProc.stderr.on('data', (d) => {
  process.stderr.write(`[SERVER ERR] ${d.toString()}`);
});

async function runTests() {
  // Wait up to 15s for server to start
  const startTime = Date.now();
  while (Date.now() - startTime < 15000) {
    try {
      const res = await fetch('http://127.0.0.1:5007/api/v1/scan-subnet?subnet=127.0.0.');
      if (res.ok) {
        serverStarted = true;
        break;
      }
    } catch (e) {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  if (!serverStarted) {
    throw new Error('Server failed to start within 15 seconds');
  }

  console.log('\n--- 1. Testing GET /api/v1/scan-subnet ---');
  const scanRes = await fetch('http://127.0.0.1:5007/api/v1/scan-subnet?subnet=127.0.0.');
  const scanData = await scanRes.json();
  console.log('Subnet Scan Result:', scanData);
  if (!scanData.success || !Array.isArray(scanData.activeNodes)) {
    throw new Error('Subnet scan failed contract assertion');
  }

  console.log('\n--- 2. Testing POST /api/v1/sync-offline-logs ---');
  const syncPayload = {
    incidents: [
      {
        userId: 'TEST_USER_OFFLINE_01',
        eventType: 'OFFLINE_DISTRESS_TEST',
        coords: { latitude: '13.0244', longitude: '77.6051' },
        timestamp: new Date().toISOString()
      }
    ],
    videoChunks: [
      {
        id: 101,
        uuid: 'test-chunk-uuid-101',
        timestamp: new Date().toISOString(),
        mimeType: 'video/webm',
        size: 4096,
        isInitSegment: true,
        iv: '0102030405060708090a0b0c',
        ciphertext: 'base64ciphertextdummydata'
      }
    ]
  };

  const syncRes = await fetch('http://127.0.0.1:5007/api/v1/sync-offline-logs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(syncPayload)
  });
  const syncData = await syncRes.json();
  console.log('Sync Offline Logs Result:', syncData);
  if (syncData.status !== 'SUCCESS_ANCHORED' || syncData.syncedCount !== 1 || syncData.chunkCount !== 1) {
    throw new Error(`Sync logs failed contract assertion: ${JSON.stringify(syncData)}`);
  }

  console.log('\n--- 3. Testing POST /api/v1/trigger-alert ---');
  const triggerPayload = {
    userId: 'TEST_UNIT_NODE',
    threatType: 'UNIT_TEST_OPTICAL_FLOW_SPIKE',
    latitude: '13.0244',
    longitude: '77.6051',
    velocity: 42.5,
    details: 'Automated test suite verification'
  };

  const alertRes = await fetch('http://127.0.0.1:5007/api/v1/trigger-alert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(triggerPayload)
  });
  const alertData = await alertRes.json();
  console.log('Trigger Alert Result:', alertData);
  if (!alertData.success || !alertData.alertId) {
    throw new Error('Trigger alert failed contract assertion');
  }

  console.log('\n[PASS] All backend endpoints passed integration verification!\n');
}

runTests()
  .then(() => {
    serverProc.kill('SIGTERM');
    process.exit(0);
  })
  .catch((err) => {
    console.error('[TEST FAILED]:', err);
    serverProc.kill('SIGKILL');
    process.exit(1);
  });
