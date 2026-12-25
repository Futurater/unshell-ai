import express from 'express';
import mongoose from 'mongoose';
import { normalizeCrn } from '../controllers/investigateController.js';
import { protect } from '../middleware/auth.js';
import Investigation from '../models/Investigation.js';
import Watch from '../models/Watch.js';
import { audit } from '../services/audit.js';
import { DAY, checkWatch, snapshot } from '../services/watch.js';

const router = express.Router();
router.use(protect);
const handle = fn => (req, res, next) => fn(req, res).catch(next);
const filters = {
  all: {},
  high: { riskScore: { $gte: 65 } },
  pending: {
    reviewStatus: { $in: [null, 'pending'] },
    $or: [{ status: 'review_required' }, { sanctionsStatus: { $ne: 'clear' } }, { riskScore: { $gte: 30 } }],
  },
  sanctions: { $or: [{ sanctionsStatus: 'potential_match' }, { sanctionsHit: true }] },
};

router.get('/', handle(async (req, res) => {
  const userId = req.user._id;
  const filter = String(req.query.filter || 'all');
  const page = Number(req.query.page || 1);
  if (!Object.hasOwn(filters, filter) || !Number.isInteger(page) || page < 1 || page > 100000) {
    return res.status(400).json({ error: 'Invalid case filter or page.' });
  }
  const limit = 10;
  const [rows, watches, counts] = await Promise.all([
    Investigation.find({ userId, ...filters[filter] })
      .select('crn companyName riskScore sanctionsHit sanctionsStatus createdAt source reviewStatus')
      .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Watch.find({ userId }).select('-snapshot.links -leaseUntil -userId').sort({ 'changes.at': -1, crn: 1 }).lean(),
    Promise.all(Object.entries(filters).map(async ([key, condition]) =>
      [key, await Investigation.countDocuments({ userId, ...condition })])),
  ]);
  res.json({ rows, watches, counts: Object.fromEntries(counts), limit });
}));

router.post('/watch', handle(async (req, res) => {
  const userId = req.user._id;
  const crn = normalizeCrn(req.body?.crn);
  if (!crn) {
    return res.status(400).json({ error: 'Enter a valid company number.' });
  }
  if (await Watch.exists({ userId, crn })) return res.json({ crn });
  const latest = await Investigation.findOne({ userId, crn, source: 'api' }).sort({ createdAt: -1 }).lean();
  if (!latest?.graph?.nodes?.length) {
    return res.status(409).json({ error: 'Run and save a registry investigation first.' });
  }
  const added = await Watch.updateOne({ userId, crn }, {
    $setOnInsert: {
      companyName: latest.companyName, caseId: latest._id,
      snapshot: snapshot(latest), checkedAt: latest.createdAt,
      nextCheckAt: new Date(latest.createdAt.getTime() + DAY),
    },
  }, { upsert: true });
  if (added.upsertedCount) await audit('watch.added', userId, latest._id);
  res.json({ crn });
}));

router.post('/watch/:crn/check', handle(async (req, res) => {
  try {
    const checked = await checkWatch({ userId: req.user._id, crn: req.params.crn });
    if (!checked) return res.status(409).json({ error: 'Watch unavailable or already checking.' });
    res.json({ checked });
  } catch {
    res.status(502).json({ error: 'Check failed. The last successful result is still available.' });
  }
}));

router.delete('/watch/:crn', handle(async (req, res) => {
  const removed = await Watch.findOneAndDelete({ userId: req.user._id, crn: req.params.crn });
  if (removed) await audit('watch.removed', req.user._id, removed.caseId);
  res.json({ removed: Boolean(removed) });
}));

export function startMonitoring() {
  let running = false;
  async function tick() {
    if (running || mongoose.connection.readyState !== 1) return;
    running = true;
    try {
      for (let i = 0; i < 10; i++) {
        if (!await checkWatch({ nextCheckAt: { $lte: new Date() } })) break;
      }
    } catch {
      console.warn('Watchlist check failed. Will retry on the next scheduled run.');
    } finally {
      running = false;
    }
  }
  tick();
  return setInterval(tick, 60_000).unref();
}

export default router;
