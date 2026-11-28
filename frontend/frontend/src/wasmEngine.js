/**
 * PRJ 542 On-Device Spatial Motion & Sensor Fusion Engine
 * Downsampled 80x60 luminance matrix differencing @ 4 FPS (250ms cadence)
 * Fused with 3-axis accelerometer kinetic shock evaluation.
 */

// Downsampled 80x60 luminance difference velocity calculation (px/s)
export function processDownsampledFrame(prevLuminance80x60, currentLuminance80x60, deltaT = 0.25) {
  if (!prevLuminance80x60 || !currentLuminance80x60 || prevLuminance80x60.length !== currentLuminance80x60.length) {
    return { velocity: 0, isMotionAnomaly: false };
  }

  const numPixels = currentLuminance80x60.length; // 4800 pixels for 80x60
  let totalDelta = 0;
  let activePixels = 0;

  for (let i = 0; i < numPixels; i++) {
    const diff = Math.abs(currentLuminance80x60[i] - prevLuminance80x60[i]);
    if (diff > 15) { // Noise floor threshold
      totalDelta += diff;
      activePixels++;
    }
  }

  // Mean luminance velocity scaled by time interval
  const velocity = activePixels > 0 ? (totalDelta / numPixels) / deltaT : 0;
  const isMotionAnomaly = velocity > 35.0;

  return { velocity, isMotionAnomaly };
}

// Compute total G-force magnitude from 3-axis accelerometer readings
export function calculateGForce(acceleration) {
  if (!acceleration) return 1.0;
  const x = acceleration.x || 0;
  const y = acceleration.y || 0;
  const z = acceleration.z || 0;

  const magnitude = Math.sqrt(x * x + y * y + z * z);
  return magnitude / 9.80665; // Normalized to 1g at rest
}

// Tiered Sensor Fusion State Machine Evaluator
export function evaluateSensorThreat(velocity, gForce, consecutiveSurges = 0) {
  // Severe kinetic impact immediately trips THREAT (> 3.0g)
  if (gForce > 3.0) {
    return { level: 'THREAT', reason: 'High-G Physical Impact (>3.0g)' };
  }

  // Dual-condition conjunction: Sustained high pixel velocity + kinetic shock (>2.0g) for 2 frames
  if (velocity > 45.0 && gForce > 2.0 && consecutiveSurges >= 1) {
    return { level: 'THREAT', reason: 'Concurrent Kinetic Strike & Visual Velocity' };
  }

  // Moderate motion or physical shake triggers WARNING
  if (velocity > 35.0 || gForce > 1.8) {
    return { level: 'WARNING', reason: 'Anomalous Motion / Agitation Detected' };
  }

  return { level: 'IDLE', reason: 'Normal Standby Monitoring' };
}

// Backward-compatible export for legacy optical flow callers
export function processFrameWasm(prevPixels, currentPixels) {
  if (!prevPixels || !currentPixels || prevPixels.length !== currentPixels.length) {
    return 0;
  }
  let motionEnergy = 0;
  let sampledPoints = 0;
  for (let i = 0; i < currentPixels.length; i += 16) {
    const diff = Math.abs(currentPixels[i] - prevPixels[i]);
    if (diff > 30) {
      motionEnergy += diff;
      sampledPoints++;
    }
  }
  return sampledPoints > 0 ? motionEnergy / sampledPoints : 0;
}
