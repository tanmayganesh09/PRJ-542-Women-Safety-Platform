const mongoose = require('mongoose');

const EvidenceChunkSchema = new mongoose.Schema({
  chunkId: { type: Number },
  uuid: { type: String, required: true, unique: true },
  timestamp: { type: Date, default: Date.now },
  mimeType: { type: String, default: 'video/webm' },
  size: { type: Number, default: 0 },
  isInitSegment: { type: Boolean, default: false },
  iv: { type: String },         // Base64 encoded 12-byte initialization vector
  ciphertext: { type: String }, // Base64 encoded encrypted payload
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('EvidenceChunk', EvidenceChunkSchema);
