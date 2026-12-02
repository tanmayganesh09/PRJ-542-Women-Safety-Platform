const mongoose = require('mongoose');

const IncidentSchema = new mongoose.Schema({
  eventId: { type: String, unique: true, sparse: true, index: true },
  userId: { type: String, required: true, trim: true },
  source: { type: String, default: 'WEB_PWA', trim: true },
  threatType: { type: String, required: true, trim: true },
  severity: { type: String, enum: ['INFO', 'WARNING', 'CRITICAL'], default: 'CRITICAL' },
  details: { type: String, default: '' },
  location: {
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    accuracy: { type: Number, default: null },
    status: { type: String, enum: ['LIVE', 'LAST_KNOWN', 'UNAVAILABLE'], default: 'UNAVAILABLE' }
  },
  status: { type: String, enum: ['TRIGGERED', 'DISPATCHED', 'RESOLVED'], default: 'TRIGGERED' },
  timestamp: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Incident', IncidentSchema);
