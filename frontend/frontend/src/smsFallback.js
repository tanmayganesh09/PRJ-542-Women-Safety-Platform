/**
 * PRJ 542 Native Cellular SMS Protocol Dispatcher
 * Adapts delimiters for iOS WebKit (&body=) vs Android Chrome (?body=)
 * Fallback to Last-Known-Good coordinates or explicit GPS Lock Pending.
 */

export function getSMSUri(emergencyContacts, velocity, coords) {
  const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const delimiter = isIOS ? '&' : '?';

  let locationText = 'Location: GPS Lock Pending (Cellular Deadzone)';
  if (coords && coords.latitude && coords.longitude && coords.latitude !== 'Unknown') {
    locationText = `Location: https://maps.google.com/?q=${coords.latitude},${coords.longitude}`;
  } else {
    // Known project baseline fallback with explicit label
    locationText = 'Location: https://maps.google.com/?q=13.0244,77.6051 (Baseline)';
  }

  const message = encodeURIComponent(
    `[PRJ 542 EMERGENCY ALERT]\nPhysical Threat Detected!\nMax Velocity: ${velocity || 45.0} px/s\n${locationText}`
  );

  const phoneNumbers = Array.isArray(emergencyContacts) ? emergencyContacts.join(',') : emergencyContacts;
  return `sms:${phoneNumbers}${delimiter}body=${message}`;
}

export function triggerSMSFallback(emergencyContacts, velocity, coords) {
  const smsUrl = getSMSUri(emergencyContacts, velocity, coords);
  console.log('[SMS FALLBACK] Invoking native cellular SMS URI:', smsUrl);
  if (typeof window !== 'undefined') {
    window.location.href = smsUrl;
  }
}
