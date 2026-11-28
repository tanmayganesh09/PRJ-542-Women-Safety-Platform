import React, { useState, useEffect, useRef } from 'react';
import { 
  ShieldAlert, 
  Activity, 
  MapPin, 
  Info, 
  PhoneCall, 
  AlertTriangle, 
  Radio, 
  Eye, 
  RefreshCw, 
  Bluetooth, 
  Video, 
  Wifi, 
  WifiOff,
  Lock,
  Unlock,
  Volume2,
  VolumeX,
  Play
} from 'lucide-react';
import { io } from 'socket.io-client';

// Offline, Cryptographic, and Sensor Modules
import { 
  initDB, 
  saveIncidentOffline, 
  saveEvidenceChunk, 
  lockThreatEvidenceWindow, 
  syncStoredIncidents,
  saveVaultAuth,
  getVaultAuth
} from './offlineStore';
import { 
  generateSalt, 
  deriveKeyFromPin, 
  generateMasterDataKey, 
  wrapKey, 
  unwrapKey, 
  encryptVideoChunk 
} from './vaultCrypto';
import { 
  processDownsampledFrame, 
  calculateGForce, 
  evaluateSensorThreat 
} from './wasmEngine';
import { getSMSUri } from './smsFallback';

// Socket.io configuration
const defaultHost = typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : '192.168.0.106';
const SOCKET_URL = `http://${defaultHost}:5005`;
const socket = io(SOCKET_URL, {
  transports: ['websocket', 'polling'],
  reconnectionAttempts: 5,
  timeout: 5000
});

export default function App() {
  // Navigation & System States
  const [activeTab, setActiveTab] = useState('monitor');
  const [systemState, setSystemState] = useState('DISARMED'); // DISARMED, ARMING, MONITORING, WARNING, THREAT
  const [statusText, setStatusText] = useState('System Disarmed');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [activeFacingMode, setActiveFacingMode] = useState('environment');
  const [bleDevice, setBleDevice] = useState(null);
  const [location, setLocation] = useState({ lat: '13.0244', lng: '77.6051', isRealGPS: false });
  const [incidents, setIncidents] = useState([]);

  // Telemetry Metrics
  const [motionVelocity, setMotionVelocity] = useState(0);
  const [currentGForce, setCurrentGForce] = useState(1.0);
  const [isRecording, setIsRecording] = useState(false);

  // Modals & User Interaction States
  const [showArmModal, setShowArmModal] = useState(false);
  const [showDisarmModal, setShowDisarmModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [showReengageBanner, setShowReengageBanner] = useState(false);
  const [isCovertMode, setIsCovertMode] = useState(false);

  // Hardware & DOM References
  const videoRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const wakeLockRef = useRef(null);
  const audioContextRef = useRef(null);
  const sirenOscillatorRef = useRef(null);
  const vaultKeyRef = useRef(null);
  const offscreenCanvasRef = useRef(null);
  const prevLuminanceRef = useRef(null);
  const consecutiveSurgesRef = useRef(0);
  const isChunk0CapturedRef = useRef(false);

  // Initialize IndexedDB on startup
  useEffect(() => {
    initDB().catch(err => console.warn('[INDEXEDDB INIT]', err));
    setIsMobileDevice(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
  }, []);

  // GPS Geolocation Watcher
  useEffect(() => {
    if (navigator.geolocation) {
      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          setLocation({
            lat: pos.coords.latitude.toFixed(4),
            lng: pos.coords.longitude.toFixed(4),
            isRealGPS: true
          });
        },
        () => console.log('Using baseline location (13.0244, 77.6051)'),
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 10000 }
      );
      return () => navigator.geolocation.clearWatch(watchId);
    }
  }, []);

  // Online / Offline & Auto-Sync Watcher
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      console.log('[NETWORK] Connection restored. Flushing offline evidence vault...');
      syncStoredIncidents();
    };

    const handleOffline = () => {
      setIsOnline(false);
      console.log('[NETWORK] Switched to 100% Zero-Internet Offline Mode.');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (navigator.onLine) {
      syncStoredIncidents();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Inbound Socket Alerts
  useEffect(() => {
    socket.on('AUTOMATIC_THREAT_ALERT', (data) => {
      handleEmergencyEscalation(data);
    });
    return () => socket.off('AUTOMATIC_THREAT_ALERT');
  }, []);

  // Pre-warm Web Audio Context for immediate tactical siren response
  const initAudioContext = () => {
    if (!audioContextRef.current) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        audioContextRef.current = new AudioContext();
        // Play an imperceptible silent buffer to unlock audio hardware on iOS
        const buffer = audioContextRef.current.createBuffer(1, 1, 22050);
        const source = audioContextRef.current.createBufferSource();
        source.buffer = buffer;
        source.connect(audioContextRef.current.destination);
        source.start(0);
      }
    }
  };

  // Tactical Siren Controller
  const startTacticalSiren = () => {
    if (isCovertMode) return;
    try {
      initAudioContext();
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume();
      }
      if (audioContextRef.current && !sirenOscillatorRef.current) {
        const osc = audioContextRef.current.createOscillator();
        const gain = audioContextRef.current.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(880, audioContextRef.current.currentTime);
        
        // Siren warble modulation
        let high = true;
        const interval = setInterval(() => {
          if (!sirenOscillatorRef.current) {
            clearInterval(interval);
            return;
          }
          if (audioContextRef.current) {
            osc.frequency.setValueAtTime(high ? 660 : 880, audioContextRef.current.currentTime);
            high = !high;
          }
        }, 200);

        gain.gain.setValueAtTime(0.8, audioContextRef.current.currentTime);
        osc.connect(gain);
        gain.connect(audioContextRef.current.destination);
        osc.start();
        sirenOscillatorRef.current = osc;
      }
    } catch (e) {
      console.warn('[SIREN ERROR]', e);
    }
  };

  const stopTacticalSiren = () => {
    if (sirenOscillatorRef.current) {
      try {
        sirenOscillatorRef.current.stop();
        sirenOscillatorRef.current.disconnect();
      } catch (e) {}
      sirenOscillatorRef.current = null;
    }
  };

  // Screen Wake Lock API Acquisition
  const acquireWakeLock = async () => {
    if ('wakeLock' in navigator) {
      try {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
        console.log('[WAKELOCK] Display lock active.');
      } catch (err) {
        console.warn('[WAKELOCK ERROR]', err.name, err.message);
      }
    }
  };

  const releaseWakeLock = async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch (e) {}
      wakeLockRef.current = null;
    }
  };

  // WebKit Track Lifecycle & Visibility Change Handler
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'hidden') {
        console.log('[WEBKIT LIFECYCLE] App backgrounded. Safely stopping video tracks to avoid WebKit crash.');
        // Cleanly stop media tracks when hidden
        if (videoRef.current && videoRef.current.srcObject) {
          const stream = videoRef.current.srcObject;
          stream.getTracks().forEach(track => {
            track.stop();
            stream.removeTrack(track);
          });
          videoRef.current.srcObject = null;
        }
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          try { mediaRecorderRef.current.stop(); } catch (e) {}
          mediaRecorderRef.current = null;
          setIsRecording(false);
        }
        releaseWakeLock();
      } else if (document.visibilityState === 'visible') {
        // When returning to foreground, show tap-to-reengage banner if monitoring was active
        if (systemState === 'MONITORING' || systemState === 'WARNING' || systemState === 'THREAT') {
          console.log('[WEBKIT LIFECYCLE] App foregrounded. Displaying re-arm overlay for explicit touch gesture.');
          setShowReengageBanner(true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [systemState]);

  // Accelerometer / DeviceMotion Listener
  useEffect(() => {
    if (systemState === 'DISARMED') return;

    const handleDeviceMotion = (event) => {
      const g = calculateGForce(event.accelerationIncludingGravity || event.acceleration);
      setCurrentGForce(parseFloat(g.toFixed(2)));

      if (systemState !== 'THREAT') {
        const evaluation = evaluateSensorThreat(motionVelocity, g, consecutiveSurgesRef.current);
        if (evaluation.level === 'THREAT') {
          handleEmergencyEscalation({
            threatType: evaluation.reason,
            velocity: motionVelocity,
            gForce: g
          });
        } else if (evaluation.level === 'WARNING' && systemState === 'MONITORING') {
          setSystemState('WARNING');
          setStatusText(`⚠️ CAUTION: ${evaluation.reason}`);
          setTimeout(() => {
            setSystemState(prev => prev === 'WARNING' ? 'MONITORING' : prev);
            setStatusText('AI Guard Active & Monitoring');
          }, 10000);
        }
      }
    };

    window.addEventListener('devicemotion', handleDeviceMotion);
    return () => window.removeEventListener('devicemotion', handleDeviceMotion);
  }, [systemState, motionVelocity]);

  // 80x60 Offscreen Canvas Spatial Motion Loop @ 4 FPS (250ms cadence)
  useEffect(() => {
    if (systemState === 'DISARMED' || activeTab !== 'monitor') return;

    const interval = setInterval(() => {
      if (videoRef.current && videoRef.current.readyState >= 2) {
        if (!offscreenCanvasRef.current) {
          offscreenCanvasRef.current = document.createElement('canvas');
          offscreenCanvasRef.current.width = 80;
          offscreenCanvasRef.current.height = 60;
        }
        const canvas = offscreenCanvasRef.current;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(videoRef.current, 0, 0, 80, 60);
          const imgData = ctx.getImageData(0, 0, 80, 60);
          const data = imgData.data;

          // Convert RGBA to 80x60 Grayscale Luminance Array (4800 bytes)
          const luminance = new Uint8Array(4800);
          for (let i = 0, j = 0; i < data.length; i += 4, j++) {
            luminance[j] = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
          }

          if (prevLuminanceRef.current) {
            const { velocity, isMotionAnomaly } = processDownsampledFrame(prevLuminanceRef.current, luminance, 0.25);
            setMotionVelocity(parseFloat(velocity.toFixed(1)));

            if (isMotionAnomaly) {
              consecutiveSurgesRef.current += 1;
            } else {
              consecutiveSurgesRef.current = Math.max(0, consecutiveSurgesRef.current - 1);
            }

            // Sensor Fusion evaluation
            if (systemState !== 'THREAT') {
              const evaluation = evaluateSensorThreat(velocity, currentGForce, consecutiveSurgesRef.current);
              if (evaluation.level === 'THREAT') {
                handleEmergencyEscalation({
                  threatType: evaluation.reason,
                  velocity: velocity,
                  gForce: currentGForce
                });
              } else if (evaluation.level === 'WARNING' && systemState === 'MONITORING') {
                setSystemState('WARNING');
                setStatusText(`⚠️ CAUTION: ${evaluation.reason}`);
                setTimeout(() => {
                  setSystemState(prev => prev === 'WARNING' ? 'MONITORING' : prev);
                  setStatusText('AI Guard Active & Monitoring');
                }, 10000);
              }
            }
          }
          prevLuminanceRef.current = luminance;
        }
      }
    }, 250);

    return () => clearInterval(interval);
  }, [systemState, activeTab, currentGForce]);

  // Start Camera Stream with WebKit Invariants
  const startCameraStream = async () => {
    // 1. Explicitly terminate any prior tracks
    if (videoRef.current && videoRef.current.srcObject) {
      const oldStream = videoRef.current.srcObject;
      oldStream.getTracks().forEach(track => {
        track.stop();
        oldStream.removeTrack(track);
      });
      videoRef.current.srcObject = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.stop(); } catch (e) {}
      mediaRecorderRef.current = null;
      setIsRecording(false);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { 
          facingMode: activeFacingMode, 
          width: { ideal: 640 }, 
          height: { ideal: 480 } 
        },
        audio: false
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      // Start continuous chunked recording
      startEvidenceRecording(stream);
      await acquireWakeLock();
      setShowReengageBanner(false);
    } catch (err) {
      console.warn('[CAMERA ERROR]', err.message);
    }
  };

  // Continuous 5-Second Video Chunking & AES-GCM Encryption
  const startEvidenceRecording = (stream) => {
    if (!stream || mediaRecorderRef.current) return;

    try {
      let mimeType = 'video/webm';
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported) {
        if (MediaRecorder.isTypeSupported('video/mp4')) {
          mimeType = 'video/mp4';
        } else if (MediaRecorder.isTypeSupported('video/webm')) {
          mimeType = 'video/webm';
        }
      }

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      isChunk0CapturedRef.current = false;

      recorder.ondataavailable = async (e) => {
        if (e.data && e.data.size > 0 && vaultKeyRef.current) {
          try {
            // First chunk contains ISO-BMFF / WebM initialization metadata
            const isInit = !isChunk0CapturedRef.current;
            if (isInit) isChunk0CapturedRef.current = true;

            const encrypted = await encryptVideoChunk(e.data, vaultKeyRef.current);
            await saveEvidenceChunk({
              timestamp: Date.now(),
              iv: encrypted.iv,
              ciphertext: encrypted.ciphertext, // Raw ArrayBuffer
              mimeType: encrypted.mimeType,
              size: encrypted.size,
              isInitSegment: isInit,
              locked: systemState === 'THREAT'
            });

            console.log(`[VAULT] Encrypted 5s chunk (${encrypted.size}b) stored. Init: ${isInit}`);
          } catch (err) {
            console.warn('[VAULT ENCRYPT ERROR]', err);
          }
        }
      };

      recorder.start(5000); // 5-second chunking
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch (err) {
      console.warn('[RECORDER INIT ERROR]', err);
    }
  };

  // Emergency Escalation Handler
  const handleEmergencyEscalation = async (alertData) => {
    setSystemState('THREAT');
    setStatusText(`🚨 THREAT DETECTED: ${alertData.threatType || 'Kinetic Hazard'}`);
    startTacticalSiren();

    const timestamp = Date.now();
    await lockThreatEvidenceWindow(timestamp);

    const newEntry = {
      id: alertData.alertId || timestamp,
      time: new Date(timestamp).toLocaleTimeString(),
      type: alertData.threatType || 'Autonomous Threat Escalation',
      coords: `${location.lat}, ${location.lng}`,
      status: navigator.onLine ? 'CHAIN_ANCHORED' : 'OFFLINE_QUEUED'
    };

    setIncidents(prev => [newEntry, ...prev]);

    // Local storage persistence
    await saveIncidentOffline({
      eventType: alertData.threatType || 'EMERGENCY_THREAT',
      velocity: alertData.velocity || motionVelocity,
      gForce: alertData.gForce || currentGForce,
      coords: { latitude: location.lat, longitude: location.lng },
      timestamp: timestamp
    });

    // If online, dispatch to backend
    if (navigator.onLine) {
      socket.emit('THREAT_DISPATCH', {
        threatType: alertData.threatType,
        latitude: location.lat,
        longitude: location.lng,
        velocity: alertData.velocity || motionVelocity,
        timestamp: timestamp
      });
      fetch(`http://${defaultHost}:5005/api/v1/trigger-alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threatType: alertData.threatType,
          latitude: location.lat,
          longitude: location.lng,
          velocity: alertData.velocity || motionVelocity
        })
      }).catch(e => console.warn('[ALERT DISPATCH FAILED]', e));
    }
  };

  // Staged SMS Dispatch Trigger with Pre-Flush Track Suspension
  const handleSMSBannerClick = (e) => {
    e.preventDefault();
    console.log('[SMS STAGING] Flushing active chunk and suspending camera tracks before OS context switch.');

    // Commit current recording chunk to IndexedDB
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.requestData(); } catch (err) {}
    }

    const emergencyContacts = ['+919876543210'];
    const smsUri = getSMSUri(emergencyContacts, motionVelocity, location);
    window.location.href = smsUri;
  };

  // Arming Flow: Prompt for PIN, Derive Key, Request Permissions, Start Camera
  const handleArmSubmit = async (e) => {
    e.preventDefault();
    if (!pinInput || pinInput.length !== 4) {
      setPinError('Please enter a 4-digit numeric Vault PIN.');
      return;
    }

    try {
      // 1. Request iOS 13+ DeviceMotionEvent permission inside this user gesture handler
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        try {
          const perm = await DeviceMotionEvent.requestPermission();
          console.log('[DEVICE MOTION PERMISSION]', perm);
        } catch (e) {
          console.warn('[DEVICE MOTION PERMISSION DENIED]', e);
        }
      }

      // 2. Pre-warm AudioContext for tactical sirens
      initAudioContext();

      // 3. Key Wrapping and Derivation
      let auth = await getVaultAuth();
      let salt;
      let masterKey;

      if (!auth) {
        // First-time setup: generate new random 16-byte salt and master key
        salt = generateSalt();
        const kek = await deriveKeyFromPin(pinInput, salt);
        masterKey = await generateMasterDataKey();
        const wrapped = await wrapKey(masterKey, kek);
        await saveVaultAuth({ wrappedKey: wrapped.wrappedKey, iv: wrapped.iv, salt: salt });
      } else {
        // Unwrapping existing key
        salt = auth.salt;
        const kek = await deriveKeyFromPin(pinInput, salt);
        masterKey = await unwrapKey(auth.wrappedKey, auth.iv, kek);
      }

      vaultKeyRef.current = masterKey;
      setSystemState('MONITORING');
      setStatusText('AI Guard Active & Monitoring');
      setShowArmModal(false);
      setPinInput('');
      setPinError('');

      // 4. Start camera stream
      await startCameraStream();
    } catch (err) {
      console.error('[ARMING ERROR]', err);
      setPinError('Failed to unlock vault with this PIN. Check PIN and try again.');
    }
  };

  // Disarming Flow: Silence Siren, Release WakeLock, Stop Media, Reset State
  const handleDisarmSubmit = async (e) => {
    e.preventDefault();
    if (!pinInput || pinInput.length !== 4) {
      setPinError('Enter your 4-digit PIN to disarm.');
      return;
    }

    try {
      const auth = await getVaultAuth();
      if (auth) {
        const kek = await deriveKeyFromPin(pinInput, auth.salt);
        // Verify key unwrapping works
        await unwrapKey(auth.wrappedKey, auth.iv, kek);
      }

      // Disarm successfully
      stopTacticalSiren();
      releaseWakeLock();

      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject;
        stream.getTracks().forEach(t => t.stop());
        videoRef.current.srcObject = null;
      }

      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop(); } catch (e) {}
        mediaRecorderRef.current = null;
        setIsRecording(false);
      }

      vaultKeyRef.current = null;
      setSystemState('DISARMED');
      setStatusText('System Disarmed');
      setShowDisarmModal(false);
      setPinInput('');
      setPinError('');
    } catch (err) {
      setPinError('Incorrect PIN. Disarm rejected.');
    }
  };

  // Single-Tap Sensor Switcher
  const toggleCameraFacing = async () => {
    const nextMode = activeFacingMode === 'user' ? 'environment' : 'user';
    setActiveFacingMode(nextMode);
    if (systemState !== 'DISARMED') {
      setTimeout(() => startCameraStream(), 100);
    }
  };

  // Manual Panic Override Button
  const handleManualPanic = () => {
    if (systemState === 'DISARMED') {
      alert('Please ARM the system with your Vault PIN before triggering distress.');
      return;
    }
    handleEmergencyEscalation({
      threatType: 'Manual Panic Override',
      velocity: 75.0,
      gForce: currentGForce
    });
  };

  return (
    <div style={styles.appContainer}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.brandGroup}>
          <ShieldAlert size={26} color="#EF4444" />
          <div>
            <h1 style={styles.title}>PRJ 542 PLATFORM</h1>
            <p style={styles.subtitle}>UN SDG 5 | 100% Offline Mobile Guard</p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div style={isOnline ? styles.onlineBadge : styles.offlineBadge}>
            {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
            <span>{isOnline ? 'ONLINE' : 'OFFLINE'}</span>
          </div>
          <div style={{ ...styles.liveBadge, backgroundColor: systemState === 'DISARMED' ? '#334155' : '#064E3B' }}>
            <span style={{ ...styles.pulseDot, backgroundColor: systemState === 'DISARMED' ? '#94A3B8' : '#34D399' }}></span>
            <span>{systemState}</span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main style={styles.contentArea}>
        {activeTab === 'monitor' && (
          <div style={styles.tabContent}>
            {/* Staged SMS SOS Action Banner */}
            {systemState === 'THREAT' && (
              <a 
                href="#sms" 
                onClick={handleSMSBannerClick}
                style={styles.threatSmsBanner}
              >
                <AlertTriangle size={24} color="#FFF" />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>🚨 THREAT ESCALATION ACTIVE</div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>TAP TO DISPATCH NATIVE SMS SOS (GPS Attached)</div>
                </div>
              </a>
            )}

            {/* Tap-to-Resume Banner (iOS WebKit Lifecycle Recovery) */}
            {showReengageBanner && (
              <button 
                onClick={() => startCameraStream()} 
                style={styles.reengageBanner}
              >
                <Play size={18} />
                <span>MONITORING PAUSED — TAP TO RE-ENGAGE AI GUARD</span>
              </button>
            )}

            {/* Guard Status Banner */}
            <div style={{
              ...styles.statusCard, 
              borderColor: systemState === 'THREAT' ? '#EF4444' : (systemState === 'WARNING' ? '#F59E0B' : '#334155')
            }}>
              <Radio size={22} color={systemState === 'THREAT' ? '#EF4444' : (systemState === 'WARNING' ? '#F59E0B' : '#10B981')} />
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: '0.75rem', color: '#9CA3AF' }}>Defense Guard State</span>
                <div style={{ 
                  fontWeight: 'bold', 
                  fontSize: '0.95rem',
                  color: systemState === 'THREAT' ? '#EF4444' : (systemState === 'WARNING' ? '#F59E0B' : '#10B981')
                }}>
                  {statusText}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '0.65rem', color: '#9CA3AF' }}>80x60 / Accel</span>
                <div style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#38BDF8' }}>
                  {motionVelocity} px/s | {currentGForce}g
                </div>
              </div>
            </div>

            {/* Arm / Disarm Controls */}
            <div style={{ display: 'flex', gap: '10px' }}>
              {systemState === 'DISARMED' ? (
                <button 
                  onClick={() => { setShowArmModal(true); setPinError(''); setPinInput(''); }} 
                  style={{ ...styles.actionBtn, backgroundColor: '#10B981' }}
                >
                  <Lock size={16} />
                  <span>ARM AI GUARD</span>
                </button>
              ) : (
                <button 
                  onClick={() => { setShowDisarmModal(true); setPinError(''); setPinInput(''); }} 
                  style={{ ...styles.actionBtn, backgroundColor: '#EF4444' }}
                >
                  <Unlock size={16} />
                  <span>DISARM / CANCEL ALARM</span>
                </button>
              )}

              <button 
                onClick={toggleCameraFacing} 
                style={{ ...styles.actionBtn, backgroundColor: '#0284C7' }}
              >
                <RefreshCw size={16} />
                <span>Switch Sensor</span>
              </button>
            </div>

            {/* Viewfinder & Evidence Recorder */}
            <div style={styles.streamContainer}>
              <div style={styles.streamHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Eye size={16} color="#38BDF8" />
                  <span style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#38BDF8' }}>
                    {activeFacingMode === 'user' ? 'FRONT SENSOR' : 'REAR SENSOR'} (80x60 MATRIX)
                  </span>
                </div>
                {isRecording && (
                  <div style={styles.recBadge}>
                    <span style={styles.recDot}></span> REC (AES-GCM VAULT)
                  </div>
                )}
              </div>

              <div style={{ position: 'relative', width: '100%', height: '240px', backgroundColor: '#000' }}>
                <video 
                  ref={videoRef} 
                  autoPlay 
                  playsInline 
                  muted 
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                />
                <div style={styles.camLabelOverlay}>
                  {systemState === 'DISARMED' 
                    ? 'STANDBY — ARM WITH PIN TO BEGIN CONTINUOUS EVIDENCE RECORDING' 
                    : `LIVE ENCRYPTED BUFFER (T-30s AUTO-LOCK) | ${activeFacingMode.toUpperCase()}`}
                </div>
              </div>
            </div>

            {/* Emergency Panic Override Button */}
            <div style={styles.sosSection}>
              <div style={{
                ...styles.sosPulseRing, 
                background: systemState === 'THREAT' ? 'rgba(239, 68, 68, 0.4)' : 'rgba(239, 68, 68, 0.15)',
                boxShadow: systemState === 'THREAT' ? '0 0 50px rgba(239, 68, 68, 0.8)' : '0 0 25px rgba(239, 68, 68, 0.3)'
              }}>
                <button 
                  onClick={handleManualPanic} 
                  style={{
                    ...styles.sosButton,
                    backgroundColor: systemState === 'THREAT' ? '#DC2626' : '#EF4444'
                  }}
                >
                  <AlertTriangle size={36} color="#FFF" />
                  <span style={{ marginTop: '4px', fontSize: '0.85rem', fontWeight: 'bold' }}>
                    {systemState === 'THREAT' ? 'THREAT ACTIVE' : 'PANIC OVERRIDE'}
                  </span>
                </button>
              </div>
            </div>

            {/* Telemetry Cards */}
            <div style={styles.grid2}>
              <div style={styles.metricCard}>
                <MapPin size={18} color="#3B82F6" />
                <div>
                  <div style={styles.metricLabel}>GPS Geolocation</div>
                  <div style={styles.metricVal}>
                    {location.lat}, {location.lng} {location.isRealGPS ? '●' : '(Baseline)'}
                  </div>
                </div>
              </div>
              <div style={styles.metricCard}>
                <ShieldAlert size={18} color="#8B5CF6" />
                <div>
                  <div style={styles.metricLabel}>Protocol Channel</div>
                  <div style={styles.metricVal}>
                    {isOnline ? 'SOCKET / CLOUD' : 'LOCAL VAULT / SMS'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Logs */}
        {activeTab === 'logs' && (
          <div style={styles.tabContent}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={styles.sectionHeader}>Autonomous Audit Trail</h2>
              <button 
                onClick={() => syncStoredIncidents()} 
                style={styles.syncBtn}
              >
                Flush / Sync Offline
              </button>
            </div>
            {incidents.length === 0 ? (
              <div style={styles.emptyState}>No autonomous threats registered yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {incidents.map((item, idx) => (
                  <div key={idx} style={styles.logCard}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 'bold', color: '#EF4444' }}>{item.type}</span>
                      <span style={styles.badge}>{item.status}</span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#9CA3AF', marginTop: '6px' }}>
                      Time: {item.time} | Coordinates: {item.coords}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Info & UN SDG 5 */}
        {activeTab === 'info' && (
          <div style={styles.tabContent}>
            <h2 style={styles.sectionHeader}>About PRJ 542 & UN SDG 5</h2>
            <div style={styles.infoCard}>
              <h3 style={{ color: '#F3F4F6', marginBottom: '8px' }}>UN SDG 5: Gender Equality & Safety</h3>
              <p style={{ color: '#D1D5DB', fontSize: '0.85rem', lineHeight: '1.4' }}>
                PRJ 542 delivers multi-protocol autonomous protection. Operating under both zero-connectivity and cloud-connected paradigms, it streams continuous evidence chunks locally into an encrypted Web Crypto AES-GCM vault and dispatches emergency telemetry autonomously.
              </p>
            </div>
            <div style={styles.infoCard}>
              <h3 style={{ color: '#F3F4F6', marginBottom: '8px' }}>Covert Monitoring Setting</h3>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.85rem', color: '#D1D5DB' }}>
                <input 
                  type="checkbox" 
                  checked={isCovertMode} 
                  onChange={(e) => setIsCovertMode(e.target.checked)} 
                />
                <span>Mute tactical siren on threat (Silent Evidence Mode)</span>
              </label>
            </div>
            <div style={styles.infoCard}>
              <h3 style={{ color: '#F3F4F6', marginBottom: '8px' }}>Emergency Hotlines</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                <a href="tel:112" style={styles.contactBtn}><PhoneCall size={16} /> National Emergency (112)</a>
                <a href="tel:1091" style={styles.contactBtn}><PhoneCall size={16} /> Women Helpline (1091)</a>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Arm PIN Modal */}
      {showArmModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalBox}>
            <h3 style={{ margin: '0 0 10px 0', fontSize: '1rem' }}>Enter 4-Digit Vault PIN to Arm</h3>
            <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: '0 0 15px 0' }}>
              Your PIN derives a local 256-bit AES-GCM key to encrypt all offline evidence chunks.
            </p>
            <form onSubmit={handleArmSubmit}>
              <input 
                type="password" 
                maxLength="4" 
                autoFocus 
                value={pinInput} 
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))} 
                placeholder="4-digit PIN (e.g. 1234)" 
                style={styles.pinInput} 
              />
              {pinError && <div style={{ color: '#EF4444', fontSize: '0.75rem', marginTop: '6px' }}>{pinError}</div>}
              <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
                <button type="button" onClick={() => setShowArmModal(false)} style={styles.cancelBtn}>Cancel</button>
                <button type="submit" style={styles.confirmArmBtn}>ARM SYSTEM</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Disarm PIN Modal */}
      {showDisarmModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalBox}>
            <h3 style={{ margin: '0 0 10px 0', fontSize: '1rem', color: '#EF4444' }}>Disarm Safety Guard</h3>
            <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: '0 0 15px 0' }}>
              Enter your 4-digit PIN to silence alarms, stop camera recording, and disarm.
            </p>
            <form onSubmit={handleDisarmSubmit}>
              <input 
                type="password" 
                maxLength="4" 
                autoFocus 
                value={pinInput} 
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))} 
                placeholder="Enter 4-digit PIN" 
                style={styles.pinInput} 
              />
              {pinError && <div style={{ color: '#EF4444', fontSize: '0.75rem', marginTop: '6px' }}>{pinError}</div>}
              <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
                <button type="button" onClick={() => setShowDisarmModal(false)} style={styles.cancelBtn}>Cancel</button>
                <button type="submit" style={styles.confirmDisarmBtn}>CONFIRM DISARM</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Persistent Bottom Navigation */}
      <nav style={styles.bottomNav}>
        <button onClick={() => setActiveTab('monitor')} style={activeTab === 'monitor' ? styles.navBtnActive : styles.navBtn}>
          <Activity size={18} /><span>Monitor</span>
        </button>
        <button onClick={() => setActiveTab('logs')} style={activeTab === 'logs' ? styles.navBtnActive : styles.navBtn}>
          <ShieldAlert size={18} /><span>Logs</span>
        </button>
        <button onClick={() => setActiveTab('info')} style={activeTab === 'info' ? styles.navBtnActive : styles.navBtn}>
          <Info size={18} /><span>Info & SDG 5</span>
        </button>
      </nav>
    </div>
  );
}

const styles = {
  appContainer: { backgroundColor: '#0F172A', color: '#F8FAFC', minHeight: '100vh', display: 'flex', flexDirection: 'column', fontFamily: 'sans-serif', maxWidth: '520px', margin: '0 auto', boxShadow: '0 0 40px rgba(0,0,0,0.5)', position: 'relative', paddingBottom: '75px' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem 1.25rem', backgroundColor: '#1E293B', borderBottom: '1px solid #334155' },
  brandGroup: { display: 'flex', alignItems: 'center', gap: '10px' },
  title: { fontSize: '1rem', fontWeight: 'bold', margin: 0 },
  subtitle: { fontSize: '0.7rem', color: '#94A3B8', margin: 0 },
  onlineBadge: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.65rem', backgroundColor: '#065F46', color: '#34D399', padding: '3px 6px', borderRadius: '4px', fontWeight: 'bold' },
  offlineBadge: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.65rem', backgroundColor: '#7F1D1D', color: '#FCA5A5', padding: '3px 6px', borderRadius: '4px', fontWeight: 'bold' },
  liveBadge: { display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.7rem', color: '#34D399', padding: '4px 8px', borderRadius: '20px', fontWeight: 'bold' },
  pulseDot: { width: '7px', height: '7px', borderRadius: '50%' },
  contentArea: { padding: '1rem', flex: 1 },
  tabContent: { display: 'flex', flexDirection: 'column', gap: '1rem' },
  statusCard: { display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: '#1E293B', padding: '0.75rem 1rem', borderRadius: '10px', border: '2px solid #334155' },
  actionBtn: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', color: '#FFF', border: 'none', padding: '10px', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' },
  threatSmsBanner: { display: 'flex', alignItems: 'center', gap: '12px', backgroundColor: '#DC2626', color: '#FFF', padding: '12px 16px', borderRadius: '10px', textDecoration: 'none', boxShadow: '0 0 20px rgba(220, 38, 38, 0.8)', animation: 'pulse 1s infinite' },
  reengageBanner: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', backgroundColor: '#0284C7', color: '#FFF', padding: '12px', borderRadius: '8px', border: 'none', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer' },
  streamContainer: { backgroundColor: '#1E293B', borderRadius: '10px', border: '1px solid #334155', overflow: 'hidden' },
  streamHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 0.85rem', backgroundColor: '#0F172A', borderBottom: '1px solid #334155' },
  recBadge: { display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: '#DC2626', color: '#FFF', padding: '3px 8px', borderRadius: '4px', fontSize: '0.7rem', fontWeight: 'bold' },
  recDot: { width: '6px', height: '6px', backgroundColor: '#FFF', borderRadius: '50%' },
  camLabelOverlay: { position: 'absolute', bottom: '6px', left: '6px', right: '6px', backgroundColor: 'rgba(15,23,42,0.85)', padding: '4px 8px', borderRadius: '4px', color: '#38BDF8', fontSize: '0.65rem', textAlign: 'center', fontWeight: 'bold' },
  sosSection: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', margin: '0.25rem 0' },
  sosPulseRing: { borderRadius: '50%', padding: '10px' },
  sosButton: { width: '120px', height: '120px', borderRadius: '50%', border: 'none', color: '#FFF', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' },
  grid2: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' },
  metricCard: { backgroundColor: '#1E293B', padding: '0.75rem', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '8px', border: '1px solid #334155' },
  metricLabel: { fontSize: '0.7rem', color: '#94A3B8' },
  metricVal: { fontSize: '0.75rem', fontWeight: 'bold', color: '#F1F5F9' },
  sectionHeader: { fontSize: '1.1rem', fontWeight: 'bold', marginBottom: '0.5rem' },
  emptyState: { textAlign: 'center', color: '#64748B', padding: '2.5rem 0', fontSize: '0.85rem' },
  logCard: { backgroundColor: '#1E293B', padding: '0.85rem', borderRadius: '8px', borderLeft: '4px solid #EF4444' },
  badge: { backgroundColor: '#8B5CF6', color: '#FFF', fontSize: '0.65rem', padding: '2px 6px', borderRadius: '4px' },
  infoCard: { backgroundColor: '#1E293B', padding: '1rem', borderRadius: '10px', border: '1px solid #334155' },
  contactBtn: { display: 'flex', alignItems: 'center', gap: '8px', backgroundColor: '#2563EB', color: '#FFF', padding: '10px', borderRadius: '6px', textDecoration: 'none', fontWeight: 'bold', fontSize: '0.85rem' },
  syncBtn: { padding: '6px 12px', backgroundColor: '#2563EB', border: 'none', borderRadius: '6px', color: '#FFF', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' },
  modalBox: { backgroundColor: '#1E293B', padding: '1.5rem', borderRadius: '12px', width: '100%', maxWidth: '360px', border: '1px solid #334155' },
  pinInput: { width: '100%', padding: '12px', fontSize: '1.25rem', textAlign: 'center', letterSpacing: '8px', backgroundColor: '#0F172A', border: '1px solid #475569', borderRadius: '8px', color: '#FFF', boxSizing: 'border-box' },
  cancelBtn: { flex: 1, padding: '10px', backgroundColor: '#475569', border: 'none', borderRadius: '6px', color: '#FFF', fontWeight: 'bold', cursor: 'pointer' },
  confirmArmBtn: { flex: 1, padding: '10px', backgroundColor: '#10B981', border: 'none', borderRadius: '6px', color: '#FFF', fontWeight: 'bold', cursor: 'pointer' },
  confirmDisarmBtn: { flex: 1, padding: '10px', backgroundColor: '#EF4444', border: 'none', borderRadius: '6px', color: '#FFF', fontWeight: 'bold', cursor: 'pointer' },
  bottomNav: { position: 'fixed', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: '520px', backgroundColor: '#1E293B', display: 'flex', justifyContent: 'space-around', padding: '10px 0', borderTop: '1px solid #334155', zIndex: 100 },
  navBtn: { background: 'none', border: 'none', color: '#94A3B8', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', fontSize: '0.7rem', cursor: 'pointer' },
  navBtnActive: { background: 'none', border: 'none', color: '#38BDF8', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', fontSize: '0.7rem', fontWeight: 'bold', cursor: 'pointer' }
};
