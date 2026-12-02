/**
 * PRJ 542 — Staged Experimental Motion & Sensor Analysis Engine
 * Note: This is a lightweight temporal heuristic, NOT a trained ML violence classifier.
 * Stages:
 *   1. Global lighting / camera-shake compensation
 *   2. Person-presence proxy (foreground spatial activity in central/upper region)
 *   3. Sliding temporal window (sustained multi-frame evidence, suppresses single head turns)
 */

const WINDOW_SIZE = 8; // 2.0s at 4 FPS (250ms cadence)
const MIN_SUSTAINED_FRAMES = 5;

export function createTemporalDetector() {
  const history = [];
  let smoothedVelocity = 0;

  return {
    reset() {
      history.length = 0;
      smoothedVelocity = 0;
    },

    evaluateFrame(prevLum, currLum, gForce = 1.0, deltaT = 0.25) {
      if (!prevLum || !currLum || prevLum.length !== currLum.length) {
        return {
          personPresent: false,
          activityState: 'ANALYSING_ACTIVITY',
          level: 'IDLE',
          velocity: 0,
          confidence: 0,
          reason: 'Initialising frame buffer'
        };
      }

      const numPixels = currLum.length; // 4800 (80x60)
      let totalDelta = 0;
      let activePixels = 0;
      let signedShift = 0;
      let centerActive = 0;

      for (let i = 0; i < numPixels; i++) {
        const rawDiff = currLum[i] - prevLum[i];
        signedShift += rawDiff;
        const absDiff = Math.abs(rawDiff);
        if (absDiff > 18) {
          totalDelta += absDiff;
          activePixels++;
          const row = Math.floor(i / 80);
          const col = i % 80;
          if (row >= 8 && row <= 52 && col >= 12 && col <= 68) {
            centerActive++;
          }
        }
      }

      const meanSignedShift = Math.abs(signedShift / numPixels);
      const activeRatio = activePixels / numPixels;
      const rawVelocity = activePixels > 0 ? (totalDelta / numPixels) / deltaT : 0;
      smoothedVelocity = 0.35 * rawVelocity + 0.65 * smoothedVelocity;

      // Stage 1: Global lighting change or camera shake suppression
      const isGlobalLightingOrShake = meanSignedShift > 12 || activeRatio > 0.65;
      if (isGlobalLightingOrShake) {
        history.push(false);
        if (history.length > WINDOW_SIZE) history.shift();
        return {
          personPresent: centerActive > 40,
          activityState: 'NORMAL_ACTIVITY',
          level: 'IDLE',
          velocity: Number(smoothedVelocity.toFixed(1)),
          confidence: 0,
          reason: 'Suppressed global lighting change or camera movement'
        };
      }

      // Stage 2: Person-presence proxy (localized foreground activity)
      const personPresent = centerActive >= 45;
      if (!personPresent && gForce <= 2.2) {
        history.push(false);
        if (history.length > WINDOW_SIZE) history.shift();
        return {
          personPresent: false,
          activityState: 'NO_PERSON_DETECTED',
          level: 'IDLE',
          velocity: Number(smoothedVelocity.toFixed(1)),
          confidence: 0,
          reason: 'No sustained person-region activity detected'
        };
      }

      // Stage 3: Single-frame anomaly candidate (must be sustained across temporal window)
      const frameAnomaly = (smoothedVelocity > 42.0 && activeRatio > 0.04 && activeRatio < 0.55) || gForce > 2.6;
      history.push(frameAnomaly);
      if (history.length > WINDOW_SIZE) history.shift();

      const sustainedCount = history.filter(Boolean).length;
      const confidence = Number((sustainedCount / WINDOW_SIZE).toFixed(2));

      if (sustainedCount >= MIN_SUSTAINED_FRAMES) {
        return {
          personPresent: true,
          activityState: 'POTENTIAL_ANOMALY',
          level: 'WARNING',
          velocity: Number(smoothedVelocity.toFixed(1)),
          confidence,
          reason: `Sustained localized motion (${sustainedCount}/${WINDOW_SIZE} frames)`
        };
      }

      if (sustainedCount >= 2) {
        return {
          personPresent: true,
          activityState: 'ANALYSING_ACTIVITY',
          level: 'IDLE',
          velocity: Number(smoothedVelocity.toFixed(1)),
          confidence,
          reason: `Analysing transient motion (${sustainedCount}/${WINDOW_SIZE} frames)`
        };
      }

      return {
        personPresent: true,
        activityState: 'NORMAL_ACTIVITY',
        level: 'IDLE',
        velocity: Number(smoothedVelocity.toFixed(1)),
        confidence,
        reason: 'Normal activity'
      };
    }
  };
}

export function calculateGForce(acceleration) {
  if (!acceleration) return 1.0;
  const x = acceleration.x || 0;
  const y = acceleration.y || 0;
  const z = acceleration.z || 0;
  return Math.sqrt(x * x + y * y + z * z) / 9.80665;
}
