"""
PRJ 542 — Optional Experimental Python Optical-Flow Detector
Note: Experimental motion heuristic only (not a certified violence classifier).
Camera initialization is deferred to __main__ so importing pure functions is safe.
"""

import os
import time
import uuid
import threading
from collections import deque
import cv2
import numpy as np
import requests
from flask import Flask, Response
from flask_cors import CORS

BACKEND_URL = os.environ.get("PRJ542_BACKEND_URL", "http://localhost:5005/api/v1/trigger-alert")
COOLDOWN_SECONDS = 8

app = Flask(__name__)
CORS(app)

latest_frame = None


def analyze_optical_flow(prev_gray, curr_gray):
    """Pure function: compute Farneback optical flow and return (is_anomaly, reason, mask)."""
    flow = cv2.calcOpticalFlowFarneback(prev_gray, curr_gray, None, 0.5, 3, 15, 3, 5, 1.2, 0)
    magnitude, _ = cv2.cartToPolar(flow[..., 0], flow[..., 1])

    global_motion_pixels = int(np.sum(magnitude > 8.0))
    height, _ = curr_gray.shape
    upper_mask = np.zeros_like(curr_gray, dtype=bool)
    upper_mask[int(height * 0.1):int(height * 0.65), :] = True

    fast_strike_pixels = (magnitude > 16.0) & upper_mask
    strike_pixel_count = int(np.sum(fast_strike_pixels))

    if global_motion_pixels < 20000 and strike_pixel_count > 650:
        return True, "Experimental Motion Anomaly (High-Velocity Localized Flow)", fast_strike_pixels
    return False, "", fast_strike_pixels


def send_alert_async(threat_type):
    try:
        payload = {
            "eventId": str(uuid.uuid4()),
            "userId": "LAPTOP_VISION_NODE",
            "source": "PYTHON_CV_ENGINE",
            "threatType": threat_type,
            "severity": "WARNING",
            "details": "Experimental Farneback optical flow anomaly (no GPS)."
        }
        requests.post(BACKEND_URL, json=payload, timeout=2)
    except Exception as e:
        print(f"[NETWORK ERROR] Could not reach backend: {e}")


def generate_frames():
    global latest_frame
    while True:
        if latest_frame is not None:
            ret_jpeg, buffer = cv2.imencode('.jpg', latest_frame)
            if ret_jpeg:
                yield (
                    b'--frame\r\n'
                    b'Content-Type: image/jpeg\r\n\r\n' + buffer.tobytes() + b'\r\n'
                )
        time.sleep(0.03)


@app.route('/video_feed')
def video_feed():
    return Response(generate_frames(), mimetype='multipart/x-mixed-replace; boundary=frame')


def main():
    global latest_frame
    cap = cv2.VideoCapture(0)
    ret, old_frame = cap.read()
    if not ret:
        print("[ERROR] Could not access laptop webcam feed.")
        cap.release()
        return

    old_gray = cv2.cvtColor(cv2.resize(old_frame, (640, 480)), cv2.COLOR_BGR2GRAY)
    last_alert_time = 0.0
    temporal_window = deque(maxlen=8)

    try:
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            frame_resized = cv2.resize(frame, (640, 480))
            frame_gray = cv2.cvtColor(frame_resized, cv2.COLOR_BGR2GRAY)

            is_anomaly, reason, mask = analyze_optical_flow(old_gray, frame_gray)
            temporal_window.append(bool(is_anomaly))
            sustained = sum(temporal_window) >= 5
            now = time.time()
            if sustained:
                frame_resized[mask] = [0, 0, 255]
                if now - last_alert_time > COOLDOWN_SECONDS:
                    last_alert_time = now
                    threading.Thread(target=send_alert_async, args=(reason,), daemon=True).start()

            old_gray = frame_gray
            latest_frame = frame_resized
            cv2.imshow("PRJ 542 Experimental Motion Guard", frame_resized)
            if cv2.waitKey(1) & 0xFF == ord('q'):
                break
    finally:
        cap.release()
        cv2.destroyAllWindows()


if __name__ == '__main__':
    main()
