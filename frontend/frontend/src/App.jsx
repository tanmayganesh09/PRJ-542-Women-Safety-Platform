import React, { useState, useEffect, useRef } from 'react';
import { ShieldAlert, Activity, MapPin, Info, PhoneCall, AlertTriangle, Radio, Eye, Monitor, RefreshCw } from 'lucide-react';
import { io } from 'socket.io-client';

const socket = io('https://192.168.0.106:5005', { secure: true, rejectUnauthorized: false });

function App() {
  const [activeTab, setActiveTab] = useState('monitor');
  const [status, setStatus] = useState("AI Guard Active & Monitoring");
  const [isThreatActive, setIsThreatActive] = useState(false);
  const [incidents, setIncidents] = useState([]);
  const [location, setLocation] = useState({ lat: "13.0244", lng: "77.6051" });
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [activeFacingMode, setActiveFacingMode] = useState("user"); // "user" (front) vs "environment" (back)
  const [autoRotate, setAutoRotate] = useState(true);
  
  const videoRef = useRef(null);

  useEffect(() => {
    // 1. Detect Mobile Device
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    setIsMobileDevice(isMobile);

    // 2. Geolocation Acquisition
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setLocation({ lat: pos.coords.latitude.toFixed(4), lng: pos.coords.longitude.toFixed(4) }),
        () => console.log("Using baseline coordinates")
      );
    }

    // 3. WebSocket Alert Listener
    socket.on('AUTOMATIC_THREAT_ALERT', (data) => {
      setIsThreatActive(true);
      setStatus(`🚨 THREAT DETECTED! ID: ${data.alertId ? data.alertId.slice(-6) : 'LIVE'}`);
      
      const newEntry = {
        id: data.alertId || Date.now(),
        time: new Date(data.timestamp || Date.now()).toLocaleTimeString(),
        type: data.threatType || 'Autonomous Threat Detected',
        coords: `${data.latitude || location.lat}, ${data.longitude || location.lng}`,
        status: "CHAIN_ANCHORED"
      };
      
      setIncidents((prev) => [newEntry, ...prev]);
      setTimeout(() => setIsThreatActive(false), 6000);
    });

    return () => socket.off('AUTOMATIC_THREAT_ALERT');
  }, []);

  // 4. Stream Management & Auto-Rotation Cycle
  useEffect(() => {
    if (isMobileDevice && activeTab === 'monitor') {
      let currentStream = null;

      const startCamera = (mode) => {
        if (videoRef.current && videoRef.current.srcObject) {
          const stream = videoRef.current.srcObject;
          stream.getTracks().forEach(track => track.stop());
        }

        navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        })
        .then((stream) => {
          currentStream = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
        })
        .catch((err) => {
          console.error("Camera Binding Error:", err);
        });
      };

      startCamera(activeFacingMode);

      // Auto-Rotation Timer: Rotates active camera every 4 seconds for full 360 coverage on iOS WebKit
      let interval = null;
      if (autoRotate) {
        interval = setInterval(() => {
          setActiveFacingMode(prev => (prev === "user" ? "environment" : "user"));
        }, 4000);
      }

      return () => {
        if (interval) clearInterval(interval);
        if (currentStream) {
          currentStream.getTracks().forEach(track => track.stop());
        }
      };
    }
  }, [isMobileDevice, activeTab, activeFacingMode, autoRotate]);

  const handleSOS = () => {
    fetch("http://192.168.0.106:5005/api/v1/trigger-alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        userId: isMobileDevice ? "DUAL_ROTATING_MOBILE_NODE" : "LAPTOP_DESKTOP_NODE", 
        threatType: "Manual Emergency Override", 
        latitude: location.lat, 
        longitude: location.lng 
      })
    });
  };

  return (
    <div style={styles.appContainer}>
      <header style={styles.header}>
        <div style={styles.brandGroup}>
          <ShieldAlert size={26} color="#EF4444" />
          <div>
            <h1 style={styles.title}>PRJ 542 PLATFORM</h1>
            <p style={styles.subtitle}>UN SDG 5 | Autonomous Safety Network</p>
          </div>
        </div>
        <div style={styles.liveBadge}>
          <span style={styles.pulseDot}></span> {isMobileDevice ? "360° GUARD ACTIVE" : "LAPTOP CAM"}
        </div>
      </header>

      <main style={styles.contentArea}>
        {activeTab === 'monitor' && (
          <div style={styles.tabContent}>
            <div style={{...styles.statusCard, borderColor: isThreatActive ? '#EF4444' : '#334155'}}>
              <Radio size={22} color={isThreatActive ? "#EF4444" : "#10B981"} />
              <div>
                <span style={{ fontSize: '0.75rem', color: '#9CA3AF' }}>System Guard Status</span>
                <div style={{ fontWeight: 'bold', color: isThreatActive ? '#EF4444' : '#10B981', fontSize: '0.95rem' }}>{status}</div>
              </div>
            </div>

            {/* CAMERA FEED DISPLAY CONTAINER */}
            <div style={styles.streamContainer}>
              <div style={styles.streamHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {isMobileDevice ? <Eye size={16} color="#38BDF8" /> : <Monitor size={16} color="#38BDF8" />}
                  <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#38BDF8' }}>
                    {isMobileDevice 
                      ? (activeFacingMode === "user" ? "ACTIVE: FRONT (SELFIE) SENSOR" : "ACTIVE: REAR (ENVIRONMENT) SENSOR") 
                      : "LAPTOP CAMERA FEED"}
                  </span>
                </div>

                {isMobileDevice && (
                  <button 
                    onClick={() => setAutoRotate(!autoRotate)} 
                    style={{
                      ...styles.rotateToggleBtn,
                      backgroundColor: autoRotate ? '#059669' : '#475569'
                    }}
                  >
                    <RefreshCw size={12} color="#FFF" className={autoRotate ? "spinIcon" : ""} />
                    <span>{autoRotate ? "360° AUTO SCAN" : "SCAN PAUSED"}</span>
                  </button>
                )}
              </div>

              {isMobileDevice ? (
                /* SMARTPHONE VIDEO FRAME */
                <div style={{ position: 'relative', width: '100%', height: '260px', backgroundColor: '#000' }}>
                  <video 
                    ref={videoRef} 
                    autoPlay 
                    playsInline 
                    muted 
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                  />
                  <div style={styles.camLabelOverlay}>
                    {activeFacingMode === "user" ? "FRONT SENSOR ACTIVE • REAR BUFFERED" : "REAR SENSOR ACTIVE • FRONT BUFFERED"}
                  </div>
                </div>
              ) : (
                /* Laptop Camera Display */
                <img 
                  src="http://192.168.0.106:5050/video_feed" 
                  alt="Laptop AI Stream"
                  style={{ width: '100%', height: '240px', objectFit: 'cover', display: 'block', backgroundColor: '#000' }}
                  onError={(e) => { e.target.alt = "Run `py detector.py` to view laptop stream."; }}
                />
              )}
            </div>

            <div style={styles.sosSection}>
              <div style={{
                ...styles.sosPulseRing, 
                background: isThreatActive ? 'rgba(239, 68, 68, 0.4)' : 'rgba(239, 68, 68, 0.15)',
                boxShadow: isThreatActive ? '0 0 50px rgba(239, 68, 68, 0.8)' : '0 0 25px rgba(239, 68, 68, 0.3)'
              }}>
                <button onClick={handleSOS} style={{
                  ...styles.sosButton,
                  backgroundColor: isThreatActive ? '#DC2626' : '#EF4444'
                }}>
                  <AlertTriangle size={36} color="#FFF" />
                  <span style={{ marginTop: '4px', fontSize: '0.9rem', fontWeight: 'bold' }}>
                    {isThreatActive ? "THREAT DETECTED" : "PANIC OVERRIDE"}
                  </span>
                </button>
              </div>
            </div>

            <div style={styles.grid2}>
              <div style={styles.metricCard}>
                <MapPin size={18} color="#3B82F6" />
                <div>
                  <div style={styles.metricLabel}>GPS Target</div>
                  <div style={styles.metricVal}>{location.lat}, {location.lng}</div>
                </div>
              </div>
              <div style={styles.metricCard}>
                <ShieldAlert size={18} color="#8B5CF6" />
                <div>
                  <div style={styles.metricLabel}>Active Mode</div>
                  <div style={styles.metricVal}>{isMobileDevice ? "360° MOBILE SCAN" : "LAPTOP"}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'logs' && (
          <div style={styles.tabContent}>
            <h2 style={styles.sectionHeader}>Autonomous Audit Trail</h2>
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
                      Time: {item.time} | Location: {item.coords}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'info' && (
          <div style={styles.tabContent}>
            <h2 style={styles.sectionHeader}>About PRJ 542 & UN SDG 5</h2>
            <div style={styles.infoCard}>
              <h3 style={{ color: '#F3F4F6', marginBottom: '8px' }}>Autonomous Safety Platform</h3>
              <p style={{ color: '#D1D5DB', fontSize: '0.85rem', lineHeight: '1.4' }}>
                PRJ 542 utilizes continuous device camera scanning and instant threat dispatch aligned with UN SDG 5 safety goals.
              </p>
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
  appContainer: { backgroundColor: '#0F172A', color: '#F8FAFC', minHeight: '100vh', display: 'flex', flexDirection: 'column', fontFamily: 'sans-serif', maxWidth: '500px', margin: '0 auto', boxShadow: '0 0 40px rgba(0,0,0,0.5)', position: 'relative', paddingBottom: '75px' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem 1.25rem', backgroundColor: '#1E293B', borderBottom: '1px solid #334155' },
  brandGroup: { display: 'flex', alignItems: 'center', gap: '10px' },
  title: { fontSize: '1rem', fontWeight: 'bold', margin: 0 },
  subtitle: { fontSize: '0.7rem', color: '#94A3B8', margin: 0 },
  liveBadge: { display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.7rem', backgroundColor: '#064E3B', color: '#34D399', padding: '4px 8px', borderRadius: '20px', fontWeight: 'bold' },
  pulseDot: { width: '7px', height: '7px', backgroundColor: '#34D399', borderRadius: '50%' },
  contentArea: { padding: '1rem', flex: 1 },
  tabContent: { display: 'flex', flexDirection: 'column', gap: '1rem' },
  statusCard: { display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: '#1E293B', padding: '0.75rem 1rem', borderRadius: '10px', border: '2px solid #334155' },
  streamContainer: { backgroundColor: '#1E293B', borderRadius: '10px', border: '1px solid #334155', overflow: 'hidden' },
  streamHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 0.85rem', backgroundColor: '#0F172A', borderBottom: '1px solid #334155' },
  rotateToggleBtn: { display: 'flex', alignItems: 'center', gap: '4px', color: '#FFF', border: 'none', padding: '4px 8px', borderRadius: '6px', fontSize: '0.65rem', fontWeight: 'bold', cursor: 'pointer' },
  camLabelOverlay: { position: 'absolute', bottom: '6px', left: '6px', right: '6px', backgroundColor: 'rgba(15,23,42,0.85)', padding: '4px 8px', borderRadius: '4px', color: '#38BDF8', fontSize: '0.7rem', textAlign: 'center', fontWeight: 'bold' },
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
  bottomNav: { position: 'fixed', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: '500px', backgroundColor: '#1E293B', display: 'flex', justifyContent: 'space-around', padding: '10px 0', borderTop: '1px solid #334155', zIndex: 100 },
  navBtn: { background: 'none', border: 'none', color: '#94A3B8', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', fontSize: '0.7rem', cursor: 'pointer' },
  navBtnActive: { background: 'none', border: 'none', color: '#38BDF8', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', fontSize: '0.7rem', fontWeight: 'bold', cursor: 'pointer' }
};

export default App;