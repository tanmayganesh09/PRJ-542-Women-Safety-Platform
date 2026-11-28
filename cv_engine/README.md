# PRJ 542 Autonomous Motion Threat Engine

## Overview
OpenCV-based Python optical flow analysis engine (`cv_engine/detector.py`) providing zero-lag, continuous physical threat and localized strike detection from video feeds.

## Interface
- `detector.py`: Main runtime loop capturing video via OpenCV `VideoCapture(0)`.
- `async_send_alert(event_type, velocity, details)`: Spawns non-blocking daemon thread posting distress payloads to `http://localhost:5005/api/v1/trigger-alert`.
- Threat Escalation States:
  - `IDLE`: Normal ambient state. Global camera motion ratio >= 0.25 triggers motion compensation filtering (ignoring head nods, camera movement).
  - `WARNING`: Peak velocity >= 32.0 px/frame with localized area ratio > 0.005.
  - `THREAT`: Peak velocity >= 65.0 px/frame with localized strike area ratio > 0.015.

## Invariants
- **Backend Dispatch Target**: Must target `http://localhost:5005/api/v1/trigger-alert` with payload `{ eventType, velocity, details, timestamp }`.
- **Non-Blocking Dispatch**: Network HTTP POST requests must execute asynchronously inside background threads to prevent frame dropping or video capture latency.
- **Shake Compensation Filter**: When >25% of the frame is in motion (`global_motion_ratio >= 0.25`), motion is treated as camera or device movement and must remain in `IDLE`.

## Side Effects
- Opens local hardware webcam device index `0`.
- Renders an X11/Win32 preview window `PRJ 542 - Escalation Threat Engine`.
- Sends outbound HTTP POST requests to port 5005.

## Verification
- Run: `py detector.py`
