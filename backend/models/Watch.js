import mongoose from 'mongoose';

const watchSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  crn: { type: String, required: true },
  companyName: String,
  caseId: mongoose.Schema.Types.ObjectId,
  snapshot: {
    owner: String,
    links: [String],
    score: Number,
    screening: String,
  },
  checkedAt: Date,
  nextCheckAt: { type: Date, required: true, index: true },
  leaseUntil: { type: Date, default: () => new Date(0) },
  failed: { type: Boolean, default: false },
  changes: [{
    at: Date,
    caseId: mongoose.Schema.Types.ObjectId,
    summary: [String],
  }],
});

watchSchema.index({ userId: 1, crn: 1 }, { unique: true });

export default mongoose.model('Watch', watchSchema);
