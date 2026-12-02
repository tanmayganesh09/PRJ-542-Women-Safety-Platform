# PRJ 542 — Project Demonstration Guide

1. **Start the backend:**
   ```powershell
   npm --prefix backend start
   ```
2. **Start the frontend:**
   ```powershell
   npm --prefix frontend/frontend run dev
   ```
3. **Open the application:**
   Navigate to `https://localhost:5173` in a modern browser (accept the local dev self-signed certificate if prompted).
4. **Show live camera monitoring:**
   Click **Arm Monitoring** and grant camera permission to display the live preview.
5. **Show GPS status:**
   Grant location permission (or deny to demonstrate `UNAVAILABLE` handling without fabricated coordinates).
6. **Demonstrate experimental motion analysis:**
   Show `Foreground Activity Detected`, `NORMAL ACTIVITY`, `Motion Anomaly Score`, and click **Trigger Demo Warning** to demonstrate **Confirm SOS** vs **Cancel (False Alarm)**.
7. **Trigger manual SOS:**
   Click **MANUAL SOS** (works even if camera/GPS are unavailable).
8. **Show incident creation:**
   Observe the status banner confirming REST persistence (`POST /api/v1/trigger-alert`).
9. **Show incident history:**
   Open the **Incidents** tab to view the new incident delivered in real time via Socket.IO.
10. **Explain the offline queue and SMS fallback:**
    - Toggle DevTools **Offline**, trigger **MANUAL SOS**, and show the incident queued in IndexedDB until server acknowledgement.
    - Click **Open SMS App (Prefilled)** to demonstrate the native `sms:` URI handoff (requires user confirmation in the messaging app).
11. **Explain limitations and future work:**
    - Motion analysis is an experimental heuristic (not a certified violence classifier).
    - In-memory MongoDB is ephemeral unless `MONGODB_URI` is configured.
    - Blockchain anchoring is `NOT_CONFIGURED`.
