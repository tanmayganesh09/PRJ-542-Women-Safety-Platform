import cv2
import numpy as np
import requests
import threading
import time
from flask import Flask, Response
from flask_cors import CORS

BACKEND_URL = "http://localhost:5005/api/v1/trigger-alert"

app = Flask(__name__)
CORS(app)

cap = cv2.VideoCapture(0)

last_alert_time = 0
cooldown = 8  # Seconds between dispatches
latest_frame = None

ret, old_frame = cap.read()
if not ret:
    print("[ERROR] Could not access laptop webcam feed.")
    exit()

old_resized = cv2.resize(old_frame, (640, 480))
old_gray = cv2.cvtColor(old_resized, cv2.COLOR_BGR2GRAY)

def send_alert_async(threat_type):
    try:
        payload = {
            "userId": "LAPTOP_VISION_NODE",
            "threatType": threat_type,
            "latitude": "13.0244",
            "longitude": "77.6051"
        }
        requests.post(BACKEND_URL, json=payload, timeout=2)
        print(f"[ALERT DISPATCHED] {threat_type} logged to backend.")
    except Exception as e:
        print(f"[NETWORK ERROR] Could not reach backend: {e}")

def camera_loop():
    global old_gray, last_alert_time, latest_frame

    print("[INFO] Tuned Laptop AI Threat Engine Active.")
    print("[INFO] Press 'q' on the pop-up window to close local preview.")

    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break

        frame_resized = cv2.resize(frame, (640, 480))
        frame_gray = cv2.cvtColor(frame_resized, cv2.COLOR_BGR2GRAY)

        current_time = time.time()
        threat_detected = False
        threat_reason = ""

        # 1. Optical Flow Calculation
        flow = cv2.calcOpticalFlowFarneback(old_gray, frame_gray, None, 0.5, 3, 15, 3, 5, 1.2, 0)
        magnitude, angle = cv2.cartToPolar(flow[..., 0], flow[..., 1])

        # 2. Camera Shake Compensation Filter
        global_motion_pixels = np.sum(magnitude > 8.0)

        # 3. High-Velocity Punch Isolation Mask (Upper 60% of frame, high magnitude threshold)
        height, width = frame_gray.shape
        upper_mask = np.zeros_like(frame_gray, dtype=bool)
        upper_mask[int(height * 0.1):int(height * 0.65), :] = True

        # Raised magnitude to 16.0 to strictly ignore head wiggling / normal movement
        fast_strike_pixels = (magnitude > 16.0) & upper_mask
        strike_pixel_count = np.sum(fast_strike_pixels)

        # Only trigger if localized motion is explosive AND not whole-body shaking
        if global_motion_pixels < 20000:
            if strike_pixel_count > 650:
                threat_detected = True
                threat_reason = "High-Velocity Physical Strike / Punch"
                frame_resized[fast_strike_pixels] = [0, 0, 255]
        else:
            cv2.putText(frame_resized, "MOTION COMPENSATION ACTIVE", (10, 70), 
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 0), 1)

        if threat_detected:
            cv2.putText(frame_resized, f"THREAT: {threat_reason}", (10, 40), 
                        cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 0, 255), 2)
            
            if current_time - last_alert_time > cooldown:
                last_alert_time = current_time
                threading.Thread(
                    target=send_alert_async, 
                    args=(threat_reason,), 
                    daemon=True
                ).start()
        else:
            cv2.putText(frame_resized, "SYSTEM GUARD - PASSIVE MONITORING", (10, 40), 
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)

        old_gray = frame_gray.copy()
        latest_frame = frame_resized.copy()

        cv2.imshow("PRJ 542 Laptop Threat Guard", frame_resized)

        if cv2.waitKey(1) & 0xFF == ord('q'):
            break

    cap.release()
    cv2.destroyAllWindows()

def generate_frames():
    global latest_frame
    while True:
        if latest_frame is not None:
            ret_jpeg, buffer = cv2.imencode('.jpg', latest_frame)
            if ret_jpeg:
                yield (b'--frame\r\n'
                       b'Content-Type: image/jpeg\r\n\r\n' + buffer.tobytes() + b'\r\n')
        time.sleep(0.03)

@app.route('/video_feed')
def video_feed():
    return Response(generate_frames(), mimetype='multipart/x-mixed-replace; boundary=frame')

if __name__ == '__main__':
    t = threading.Thread(target=camera_loop, daemon=True)
    t.start()
    app.run(host='0.0.0.0', port=5050, threaded=True)