import mongoose from 'mongoose';

// Keep identifying evidence, questions, documents, and credentials out of the log.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  caseId: mongoose.Schema.Types.ObjectId,
  event: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});
schema.index({ userId: 1, createdAt: -1 });

const AuditEvent = mongoose.model('AuditEvent', schema);

export async function audit(event, userId, caseId) {
  if (!userId) return;
  try {
    await AuditEvent.create({ event, userId, caseId });
  } catch {
    console.error(JSON.stringify({ event: 'audit.write_failed', action: event }));
  }
}

export async function recentActivity(req, res, next) {
  try {
    const events = await AuditEvent.find({ userId: req.user._id })
      .sort({ createdAt: -1 }).limit(50).select('event createdAt caseId').lean();
    res.json({ events });
  } catch (error) {
    next(error);
  }
}
