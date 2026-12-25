import mongoose from 'mongoose';

/**
 * Persists every completed investigation so users can browse history
 * and the developer can demonstrate database integration in interviews.
 *
 * The `graph` field stores the full React Flow node/edge payload as a
 * mixed object — no sub-schema needed since its shape varies by pipeline.
 */
const investigationSchema = new mongoose.Schema({
  crn: {
    type: String,
    required: true,
    index: true,
    uppercase: true,
    trim: true,
  },
  companyName: { type: String, default: null },   // e.g. "MONZO BANK LIMITED"
  riskScore:   { type: Number, default: null },
  riskLabel:   { type: String, default: null },   // e.g. "HIGH", "MEDIUM", "LOW"
  verdict:     { type: String, default: null },
  resolvedUbo: { type: String, default: null },
  sanctionsStatus: String,
  status: String,
  parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Investigation' },
  reviewStatus: { type: String, default: 'pending' },
  reviews: [{
    text: { type: String, maxlength: 2000 },
    decision: { type: String, enum: ['note', 'approved', 'rejected', 'escalated'] },
    createdAt: { type: Date, default: Date.now },
  }],
  confidenceScore: Number,
  documentType: String, warnings: [String], extractionConfidence: Number,
  pdfVerified: Boolean,
  uboType: String,
  officers: mongoose.Schema.Types.Mixed,
  sanctionsHit: { type: Boolean, default: false },
  sanctionsDetail: { type: String, default: '' },
  cumulativeVectors: { type: [String], default: [] },
  isDeadEnd:   { type: Boolean, default: false },
  graph:       { type: mongoose.Schema.Types.Mixed, default: null },  // { nodes, edges }
  flags:       { type: [String], default: [] },
  fatalFlags:  { type: [String], default: [] },
  stats:       { type: mongoose.Schema.Types.Mixed, default: null },
  source:      { type: String, enum: ['api', 'document'], default: 'api' },
  userId:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, default: null },
  userEmail:   { type: String, default: null },
  createdAt:   { type: Date, default: Date.now },
});

investigationSchema.index({ userId: 1, createdAt: -1 });
investigationSchema.index({ userId: 1, crn: 1, source: 1, createdAt: -1 });

export default mongoose.model('Investigation', investigationSchema);
