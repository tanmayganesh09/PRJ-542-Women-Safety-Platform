import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ShieldAlert,
  Activity,
  MapPin,
  PhoneCall,
  AlertTriangle,
  Eye,
  RefreshCw,
  Wifi,
  WifiOff,
  Trash2,
  Plus,
  CheckCircle2,
  XCircle,
  Settings,
  History,
  Users
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  initDB,
  saveIncidentOffline,
  getPendingIncidents,
  syncStoredIncidents,
  clearAllLocalData
} from './offlineStore';
import {
  createTemporalDetector,
  calculateGForce
} from './wasmEngine';
import { triggerSMSFallback } from './smsFallback';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:5005`
    : 'http://localhost:5005');

const CONTACTS_STORAGE_KEY = 'prj542_trusted_contacts_v1';

function loadContacts() {
  try {
    const raw = localStorage.getItem(CONTACTS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState('monitor');
  const [monitorState, setMonitorState] = useState('DISARMED'); // DISARMED | ARMING | MONITORING | WARNING
  const [warningReason, setWarningReason] = useState('');
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [socketStatus, setSocketStatus] = useState('Connecting'); // Connecting | Connected | Reconnecting | Disconnected
  const [backendHealth, setBackendHealth] = useState({ status: 'checking', dbMode: 'checking' });

  // Sensors & Permissions
  const [cameraStatus, setCameraStatus] = useState('IDLE'); // IDLE | ACTIVE | DENIED | UNAVAILABLE | PAUSED_HIDDEN
  const motionSupported = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  const [velocity, setVelocity] = useState(0);
  const [gForce, setGForce] = useState(1.0);
  const [personDetected, setPersonDetected] = useState(false);
  const [activityState, setActivityState] = useState('NORMAL_ACTIVITY');
  const [detectionConfidence, setDetectionConfidence] = useState(0);

  // Location (never fabricated)
  const [location, setLocation] = useState({
    latitude: null,
    longitude: null,
    accuracy: null,
    timestamp: null,
    status: 'UNAVAILABLE' // LIVE | LAST_KNOWN | UNAVAILABLE
  });
  const [locationError, setLocationError] = useState('');

  // Incidents & Offline Queue
  const [incidents, setIncidents] = useState([]);
  const [pendingIncidents, setPendingIncidents] = useState([]);
  const [syncMessage, setSyncMessage] = useState('');
  const [statusBanner, setStatusBanner] = useState('');

  // Trusted Contacts
  const [contacts, setContacts] = useState(loadContacts);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [editingContactId, setEditingContactId] = useState(null);
  const [contactError, setContactError] = useState('');
  const [smsPreview, setSmsPreview] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const prevFrameRef = useRef(null);
  const detectorRef = useRef(createTemporalDetector());
  const lastWarningAtRef = useRef(0);
  const gForceRef = useRef(1.0);

  const refreshPending = useCallback(async () => {
    try {
      const list = await getPendingIncidents();
      setPendingIncidents(list);
    } catch {
      // IndexedDB unavailable
    }
  }, []);

  const fetchHealthAndIncidents = useCallback(async () => {
    try {
      const [hRes, iRes] = await Promise.all([
        fetch(`${API_BASE_URL}/health`),
        fetch(`${API_BASE_URL}/api/v1/incidents`)
      ]);
      if (hRes.ok) {
        setBackendHealth(await hRes.json());
      }
      if (iRes.ok) {
        const data = await iRes.json();
        if (Array.isArray(data.incidents)) {
          setIncidents(data.incidents);
        }
      }
    } catch {
      setBackendHealth({ status: 'unreachable', dbMode: 'unknown' });
    }
  }, []);

  const handleSyncOffline = useCallback(async () => {
    const res = await syncStoredIncidents(API_BASE_URL);
    await refreshPending();
    if (res.status === 'SYNCED') {
      setSyncMessage(`Synced ${res.syncedCount} queued incident(s).`);
      fetchHealthAndIncidents();
    } else if (res.status === 'FAILED') {
      setSyncMessage('Sync failed — queued incidents preserved in IndexedDB.');
    }
  }, [refreshPending, fetchHealthAndIncidents]);

  // Initialize DB, Health, Socket.IO, and Online/Offline listeners
  useEffect(() => {
    initDB().then(refreshPending).catch(() => {});
    Promise.resolve().then(() => fetchHealthAndIncidents());

    const socket = io(API_BASE_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
      timeout: 5000
    });

    socket.on('connect', () => {
      setSocketStatus('Connected');
      fetchHealthAndIncidents();
    });
    socket.on('reconnect_attempt', () => setSocketStatus('Reconnecting'));
    socket.on('connect_error', () => setSocketStatus('Disconnected'));
    socket.on('disconnect', () => setSocketStatus('Disconnected'));
    socket.on('AUTOMATIC_THREAT_ALERT', (alert) => {
      setIncidents((prev) => {
        if (prev.some((i) => i.eventId && i.eventId === alert.eventId)) {
          return prev;
        }
        return [alert, ...prev];
      });
    });

    const onOnline = () => {
      setIsOnline(true);
      handleSyncOffline();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const healthTimer = setInterval(() => {
      fetchHealthAndIncidents();
    }, 10000);

    return () => {
      clearInterval(healthTimer);
      socket.disconnect();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchHealthAndIncidents, handleSyncOffline, refreshPending]);

  // Geolocation watcher (only when user requests or arms)
  const requestLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setLocationError('Geolocation API is not supported by this browser.');
      return;
    }
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          timestamp: pos.timestamp,
          status: 'LIVE'
        });
      },
      (err) => {
        setLocationError(`Location unavailable (${err.message}). SOS will still work without coordinates.`);
        setLocation((prev) =>
          prev.latitude !== null ? { ...prev, status: 'LAST_KNOWN' } : { ...prev, status: 'UNAVAILABLE' }
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }, []);

  // Camera & Motion lifecycle cleanup
  const stopMonitoring = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevFrameRef.current = null;
    setCameraStatus('IDLE');
    setMonitorState('DISARMED');
    setWarningReason('');
  }, []);

  const startMonitoring = async () => {
    setMonitorState('ARMING');
    requestLocation();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStatus('UNAVAILABLE');
      setMonitorState('DISARMED');
      setStatusBanner('Camera API unavailable (requires HTTPS or localhost).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraStatus('ACTIVE');
      setMonitorState('MONITORING');
      setStatusBanner('Monitoring active (Experimental Motion Analysis).');
    } catch (err) {
      setCameraStatus(err.name === 'NotAllowedError' ? 'DENIED' : 'UNAVAILABLE');
      setMonitorState('DISARMED');
      setStatusBanner(`Camera access ${err.name === 'NotAllowedError' ? 'denied' : 'unavailable'}. Manual SOS remains available.`);
    }
  };

  // Page visibility handling (honest browser backgrounding)
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && monitorState === 'MONITORING') {
        setCameraStatus('PAUSED_HIDDEN');
      } else if (!document.hidden && monitorState === 'MONITORING' && streamRef.current) {
        setCameraStatus('ACTIVE');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [monitorState]);

  // Cleanup on unmount
  useEffect(() => () => stopMonitoring(), [stopMonitoring]);

  // DeviceMotion listener
  useEffect(() => {
    if (monitorState !== 'MONITORING' && monitorState !== 'WARNING') return undefined;
    if (!motionSupported) {
      return undefined;
    }
    const onMotion = (e) => {
      const g = calculateGForce(e.accelerationIncludingGravity || e.acceleration);
      gForceRef.current = g;
      setGForce(Number(g.toFixed(2)));
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [monitorState]);

  // Experimental 80x60 luminance differencing loop @ 4 FPS
  useEffect(() => {
    if (monitorState !== 'MONITORING') return undefined;
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 60;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const interval = setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || document.hidden) return;

      ctx.drawImage(video, 0, 0, 80, 60);
      const imgData = ctx.getImageData(0, 0, 80, 60).data;
      const lum = new Uint8Array(4800);
      for (let i = 0; i < 4800; i++) {
        const idx = i * 4;
        lum[i] = Math.round(0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2]);
      }

      if (prevFrameRef.current) {
        const res = detectorRef.current.evaluateFrame(prevFrameRef.current, lum, gForceRef.current, 0.25);
        setVelocity(res.velocity);
        setPersonDetected(res.personPresent);
        setActivityState(res.activityState);
        setDetectionConfidence(res.confidence);
        const now = Date.now();
        if (res.level === 'WARNING' && now - lastWarningAtRef.current > 12000) {
          lastWarningAtRef.current = now;
          setWarningReason(`${res.reason} (Motion Anomaly Score: ${Math.round(res.confidence * 100)}%)`);
          setMonitorState('WARNING');
        }
      }
      prevFrameRef.current = lum;
    }, 250);

    return () => clearInterval(interval);
  }, [monitorState]);

  // Canonical SOS / Incident Dispatch
  const dispatchIncident = async ({ threatType, source, details }) => {
    const eventId = crypto.randomUUID ? crypto.randomUUID() : `evt-${Date.now()}-${Math.random()}`;
    const payload = {
      eventId,
      userId: 'PRJ542_WEB_USER',
      source,
      threatType,
      severity: 'CRITICAL',
      details,
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracy,
      locationStatus: location.status,
      timestamp: new Date().toISOString()
    };

    if (!isOnline) {
      await saveIncidentOffline(payload);
      await refreshPending();
      setStatusBanner('Offline: Incident queued in IndexedDB for automatic sync.');
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/trigger-alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatusBanner(`Incident recorded (${threatType}).`);
      fetchHealthAndIncidents();
    } catch {
      await saveIncidentOffline(payload);
      await refreshPending();
      setStatusBanner('Backend unreachable: Incident queued in IndexedDB.');
    }
  };

  const handleManualSOS = () => {
    dispatchIncident({
      threatType: 'MANUAL_SOS',
      source: 'USER_SOS_BUTTON',
      details: 'Manual SOS triggered by user.'
    });
  };

  const handleDemoWarning = () => {
    setWarningReason('DEMO EVENT: Simulated Motion Anomaly');
    setMonitorState('WARNING');
  };

  const handleConfirmWarning = () => {
    dispatchIncident({
      threatType: 'CONFIRMED_MOTION_WARNING',
      source: 'EXPERIMENTAL_MOTION_ANALYSIS',
      details: warningReason || 'User confirmed motion warning.'
    });
    setMonitorState('MONITORING');
    setWarningReason('');
  };

  const handleCancelWarning = () => {
    setMonitorState(cameraStatus === 'ACTIVE' ? 'MONITORING' : 'DISARMED');
    setWarningReason('');
    setStatusBanner('Warning cancelled (marked false alarm).');
  };

  const handleSMSHandoff = () => {
    const primary = contacts.filter((c) => c.isPrimary);
    const targets = primary.length > 0 ? primary : contacts;
    const res = triggerSMSFallback(targets, velocity, location, 'PRJ 542 SOS');
    if (res.opened) {
      setSmsPreview(res.uri);
      setStatusBanner('Messaging app opened — please confirm sending in your SMS app. (On desktop, a compatible SMS app is required.)');
    } else {
      setStatusBanner(res.reason);
    }
  };

  const handleSaveContact = (e) => {
    e.preventDefault();
    const cleaned = contactPhone.replace(/[^\d+]/g, '');
    if (!contactName.trim() || !/^\+?[1-9]\d{6,14}$/.test(cleaned)) {
      setContactError('Enter a valid name and phone number with country code (e.g. +15550100).');
      return;
    }
    let updated;
    if (editingContactId) {
      updated = contacts.map((c) => (c.id === editingContactId ? { ...c, name: contactName.trim(), phone: cleaned } : c));
      setEditingContactId(null);
    } else {
      updated = [...contacts, { id: Date.now().toString(), name: contactName.trim(), phone: cleaned, isPrimary: contacts.length === 0 }];
    }
    setContacts(updated);
    localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(updated));
    setContactName('');
    setContactPhone('');
    setContactError('');
  };

  const handleTogglePrimary = (id) => {
    const updated = contacts.map((c) => (c.id === id ? { ...c, isPrimary: !c.isPrimary } : c));
    setContacts(updated);
    localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(updated));
  };

  const handleDeleteContact = (id) => {
    const updated = contacts.filter((c) => c.id !== id);
    setContacts(updated);
    localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(updated));
  };

  const handleClearData = async () => {
    await clearAllLocalData();
    localStorage.removeItem(CONTACTS_STORAGE_KEY);
    setContacts([]);
    await refreshPending();
    setStatusBanner('Local IndexedDB queue and saved contacts cleared.');
  };

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '16px', fontFamily: 'system-ui, sans-serif', color: '#e2e8f0', backgroundColor: '#0f172a', minHeight: '100vh' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderBottom: '1px solid #334155', paddingBottom: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldAlert size={22} color="#f43f5e" /> PRJ 542 — Safety Monitoring (Academic PoC)
          </h1>
          <small style={{ color: '#94a3b8' }}>
            DB: {backendHealth.dbMode} | Socket: {socketStatus}
          </small>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 999, fontSize: '0.8rem', backgroundColor: isOnline ? '#064e3b' : '#7f1d1d' }}>
            {isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
            {isOnline ? 'Internet: Online' : 'Internet: Offline'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 999, fontSize: '0.8rem', backgroundColor: backendHealth.status === 'ok' ? '#1e3a8a' : '#7c2d12' }}>
            Backend: {backendHealth.status === 'ok' ? 'Connected' : 'Unreachable'}
          </span>
          {backendHealth.status !== 'ok' && (
            <button onClick={fetchHealthAndIncidents} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', fontSize: '0.8rem', cursor: 'pointer' }}>
              Retry
            </button>
          )}
          <button
            onClick={handleManualSOS}
            aria-label="Trigger Manual SOS"
            style={{ backgroundColor: '#e11d48', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 16px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <AlertTriangle size={18} /> MANUAL SOS
          </button>
        </div>
      </header>

      {statusBanner && (
        <div role="status" style={{ backgroundColor: '#1e293b', border: '1px solid #475569', borderRadius: 8, padding: '10px 14px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{statusBanner}</span>
          <button onClick={() => setStatusBanner('')} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>Dismiss</button>
        </div>
      )}

      {monitorState === 'WARNING' && (
        <div role="alert" style={{ backgroundColor: '#7f1d1d', border: '2px solid #f43f5e', borderRadius: 8, padding: 16, marginBottom: 16 }}>
          <h2 style={{ margin: '0 0 8px 0', fontSize: '1.1rem' }}>Warning: {warningReason}</h2>
          <p style={{ margin: '0 0 12px 0', fontSize: '0.9rem' }}>Confirm to dispatch an incident alert, or cancel if this is a false alarm.</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={handleConfirmWarning} style={{ backgroundColor: '#e11d48', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} /> Confirm SOS
            </button>
            <button onClick={handleCancelWarning} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
              <XCircle size={16} /> Cancel (False Alarm)
            </button>
          </div>
        </div>
      )}

      <nav aria-label="Main navigation" style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {[
          { id: 'monitor', label: 'Monitor', icon: Eye },
          { id: 'contacts', label: `Contacts (${contacts.length})`, icon: Users },
          { id: 'incidents', label: `Incidents (${incidents.length + pendingIncidents.length})`, icon: History },
          { id: 'settings', label: 'Settings', icon: Settings }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 6,
                border: '1px solid #334155',
                backgroundColor: active ? '#2563eb' : '#1e293b',
                color: '#fff',
                cursor: 'pointer'
              }}
            >
              <Icon size={16} /> {tab.label}
            </button>
          );
        })}
      </nav>

      {activeTab === 'monitor' && (
        <main style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <section style={{ backgroundColor: '#1e293b', padding: 16, borderRadius: 8, border: '1px solid #334155' }}>
            <h2 style={{ marginTop: 0, fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Eye size={18} /> Experimental Motion Analysis
            </h2>
            <p style={{ fontSize: '0.85rem', color: '#94a3b8' }}>
              State: <strong>{monitorState}</strong> | Camera: <strong>{cameraStatus}</strong>
            </p>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              style={{ width: '100%', borderRadius: 6, backgroundColor: '#020617', minHeight: 180, objectFit: 'cover' }}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              {monitorState === 'DISARMED' ? (
                <button onClick={startMonitoring} style={{ backgroundColor: '#16a34a', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', fontWeight: 600 }}>
                  Arm Monitoring
                </button>
              ) : (
                <button onClick={stopMonitoring} style={{ backgroundColor: '#dc2626', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', fontWeight: 600 }}>
                  Disarm
                </button>
              )}
              <button onClick={handleDemoWarning} style={{ backgroundColor: '#d97706', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer' }}>
                Trigger Demo Warning
              </button>
            </div>
          </section>

          <section style={{ backgroundColor: '#1e293b', padding: 16, borderRadius: 8, border: '1px solid #334155', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity size={18} /> Telemetry & Location
            </h2>
            <div>Foreground: <strong>{personDetected ? 'Foreground Activity Detected' : 'No Foreground Activity'}</strong></div>
            <div>Activity: <strong>{monitorState === 'WARNING' ? 'Warning awaiting confirmation' : activityState.replace(/_/g, ' ')}</strong></div>
            <div>Classifier: <strong>Model unavailable (Experimental temporal heuristic)</strong></div>
            <div>Motion Anomaly Score: <strong>{Math.round(detectionConfidence * 100)}%</strong> | Velocity: <strong>{velocity} px/s</strong></div>
            <div>Accelerometer: <strong>{motionSupported ? `${gForce} g` : 'Not supported on this device'}</strong></div>
            <div style={{ borderTop: '1px solid #334155', paddingTop: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <MapPin size={16} /> Location Status: <strong>{location.status}</strong>
              </div>
              {location.latitude !== null ? (
                <div style={{ fontSize: '0.85rem', color: '#cbd5e1' }}>
                  {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)} (±{location.accuracy ?? '?'}m)
                </div>
              ) : (
                <div style={{ fontSize: '0.85rem', color: '#94a3b8' }}>Coordinates unavailable.</div>
              )}
              {locationError && <div style={{ fontSize: '0.8rem', color: '#fca5a5', marginTop: 4 }}>{locationError}</div>}
              <button onClick={requestLocation} style={{ marginTop: 8, backgroundColor: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                Refresh GPS
              </button>
            </div>
            <div style={{ borderTop: '1px solid #334155', paddingTop: 10 }}>
              <button onClick={handleSMSHandoff} style={{ backgroundColor: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
                <PhoneCall size={16} /> Open SMS App (Prefilled)
              </button>
              {smsPreview && (
                <div style={{ marginTop: 8, fontSize: '0.75rem', color: '#94a3b8', wordBreak: 'break-all' }}>
                  SMS URI generated. On desktop, copy/open on a mobile device if no SMS app is registered.
                </div>
              )}
            </div>
          </section>
        </main>
      )}

      {activeTab === 'contacts' && (
        <section style={{ backgroundColor: '#1e293b', padding: 16, borderRadius: 8, border: '1px solid #334155' }}>
          <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Trusted Emergency Contacts (Test Contacts Only)</h2>
          <p style={{ fontSize: '0.85rem', color: '#94a3b8' }}>
            Contacts are stored locally in your browser&apos;s <code>localStorage</code> and used only to prefill your device&apos;s native SMS app.
          </p>
          <form onSubmit={handleSaveContact} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <input
              type="text"
              placeholder="Contact Name"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              style={{ padding: 8, borderRadius: 6, border: '1px solid #475569', backgroundColor: '#0f172a', color: '#fff' }}
            />
            <input
              type="tel"
              placeholder="Phone (e.g. +15550100)"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              style={{ padding: 8, borderRadius: 6, border: '1px solid #475569', backgroundColor: '#0f172a', color: '#fff' }}
            />
            <button type="submit" style={{ backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
              <Plus size={16} /> {editingContactId ? 'Update' : 'Add'}
            </button>
          </form>
          {contactError && <p style={{ color: '#fca5a5', fontSize: '0.85rem' }}>{contactError}</p>}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {contacts.map((c) => (
              <li key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0f172a', padding: '8px 12px', borderRadius: 6, gap: 8, flexWrap: 'wrap' }}>
                <span>
                  <strong>{c.name}</strong> — {c.phone} {c.isPrimary && <em style={{ color: '#38bdf8', fontSize: '0.8rem' }}>(Primary)</em>}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => handleTogglePrimary(c.id)} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 8px', fontSize: '0.75rem', cursor: 'pointer' }}>
                    {c.isPrimary ? 'Unset Primary' : 'Set Primary'}
                  </button>
                  <button onClick={() => { setEditingContactId(c.id); setContactName(c.name); setContactPhone(c.phone); }} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 8px', fontSize: '0.75rem', cursor: 'pointer' }}>
                    Edit
                  </button>
                  <button onClick={() => handleDeleteContact(c.id)} aria-label={`Delete ${c.name}`} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}>
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {activeTab === 'incidents' && (
        <section style={{ backgroundColor: '#1e293b', padding: 16, borderRadius: 8, border: '1px solid #334155' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Incident History & Offline Queue</h2>
            <button onClick={handleSyncOffline} style={{ backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
              <RefreshCw size={14} /> Sync Pending ({pendingIncidents.length})
            </button>
          </div>
          {syncMessage && <p style={{ fontSize: '0.85rem', color: '#93c5fd' }}>{syncMessage}</p>}
          {pendingIncidents.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <h3 style={{ fontSize: '0.9rem', color: '#fbbf24' }}>Pending Offline Queue (IndexedDB)</h3>
              {pendingIncidents.map((p) => (
                <div key={p.id || p.eventId} style={{ backgroundColor: '#0f172a', padding: 10, borderRadius: 6, marginBottom: 6, borderLeft: '3px solid #fbbf24' }}>
                  <strong>{p.threatType}</strong> — {new Date(p.timestamp).toLocaleString()} (PENDING SYNC)
                </div>
              ))}
            </div>
          )}
          <div>
            {incidents.length === 0 ? (
              <p style={{ color: '#94a3b8' }}>No incidents recorded yet.</p>
            ) : (
              incidents.map((inc) => (
                <div key={inc._id || inc.alertId || inc.eventId} style={{ backgroundColor: '#0f172a', padding: 10, borderRadius: 6, marginBottom: 8 }}>
                  <div><strong>{inc.threatType}</strong> ({inc.status || 'TRIGGERED'})</div>
                  <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>
                    {new Date(inc.timestamp).toLocaleString()} | Source: {inc.source || 'WEB_PWA'} | Location: {inc.location?.status || inc.locationStatus || 'UNAVAILABLE'}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {activeTab === 'settings' && (
        <section style={{ backgroundColor: '#1e293b', padding: 16, borderRadius: 8, border: '1px solid #334155' }}>
          <h2 style={{ marginTop: 0, fontSize: '1rem' }}>System Settings & Limitations</h2>
          <p style={{ fontSize: '0.85rem', color: '#cbd5e1' }}>
            <strong>Academic Proof of Concept:</strong> Motion analysis is experimental and not a certified assault detector. SMS handoff opens your native messaging app and requires manual confirmation. Blockchain anchoring is currently <code>NOT_CONFIGURED</code>.
          </p>
          <p style={{ fontSize: '0.85rem', color: '#94a3b8' }}>
            Backend API: <code>{API_BASE_URL}</code> | Database Mode: <code>{backendHealth.dbMode}</code>
          </p>
          <button onClick={handleClearData} style={{ backgroundColor: '#dc2626', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Trash2 size={16} /> Delete All Local Data
          </button>
        </section>
      )}
    </div>
  );
}
