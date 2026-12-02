/**
 * PRJ 542 Native Cellular SMS Protocol Dispatcher
 * Adapts delimiters for iOS WebKit (&body=) vs Android Chrome (?body=).
 * Never fabricates coordinates; includes a map link only when actual coordinates exist.
 */

export function getSMSUri(emergencyContacts, velocity, coords, details = '') {
  const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const delimiter = isIOS ? '&' : '?';

  const hasValidCoords =
    coords &&
    coords.latitude !== null &&
    coords.longitude !== null &&
    Number.isFinite(Number(coords.latitude)) &&
    Number.isFinite(Number(coords.longitude));

  const locationText = hasValidCoords
    ? `Location (${coords.status || 'GPS'}): https://maps.google.com/?q=${Number(coords.latitude).toFixed(6)},${Number(coords.longitude).toFixed(6)}`
    : 'Location: Unavailable (GPS permission denied or lock pending)';

  const detailLine = details ? `\nDetails: ${details}` : '';
  const velocityLine = Number.isFinite(Number(velocity)) && Number(velocity) > 0
    ? `\nMotion Metric: ${Number(velocity).toFixed(1)} px/s`
    : '';

  const message = encodeURIComponent(
    `[PRJ 542 DEMO EMERGENCY ALERT]\nManual/Sensor SOS triggered.${velocityLine}${detailLine}\n${locationText}`
  );

  const list = Array.isArray(emergencyContacts) ? emergencyContacts : [emergencyContacts];
  const phoneNumbers = list
    .map((c) => (typeof c === 'string' ? c : c?.phone || ''))
    .map((p) => p.replace(/[^\d+]/g, ''))
    .filter(Boolean)
    .join(',');

  if (!phoneNumbers) {
    return null;
  }

  return `sms:${phoneNumbers}${delimiter}body=${message}`;
}

export function triggerSMSFallback(emergencyContacts, velocity, coords, details = '') {
  const smsUrl = getSMSUri(emergencyContacts, velocity, coords, details);
  if (!smsUrl) {
    return { opened: false, reason: 'No valid trusted contact phone number configured.' };
  }
  if (typeof window !== 'undefined') {
    window.location.href = smsUrl;
  }
  return { opened: true, uri: smsUrl };
}
