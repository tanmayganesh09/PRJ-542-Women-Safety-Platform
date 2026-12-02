# PRJ 542 — Local Demonstration Guide

## 1. Start Backend & Frontend (PowerShell)

Terminal 1 (Backend):
```powershell
npm --prefix backend start
```

Terminal 2 (Frontend):
```powershell
npm --prefix frontend/frontend run dev
```

Open in browser: `http://localhost:5173`

## 2. Repeatable Demo Sequence

1. Open **Contacts** tab and add a test contact (e.g., `Demo Contact`, `+15550100`).
2. Return to **Monitor** tab and click **Arm Monitoring** (grant camera & location permissions if prompted).
3. Click **Trigger Demo Warning** to simulate a `DEMO EVENT` motion anomaly.
4. Click **Cancel (False Alarm)** to demonstrate false-alarm dismissal, or **Confirm SOS** to dispatch an incident.
5. Click **MANUAL SOS** and verify the incident appears in **Incidents** via Socket.IO.
6. Toggle browser DevTools → **Network → Offline**, click **MANUAL SOS** again, and verify it queues in **Pending Offline Queue (IndexedDB)**.
7. Restore **Online** mode and verify automatic sync clears the pending queue.
8. Click **Open SMS App (Prefilled)** to demonstrate the native `sms:` handoff without sending an actual message.
