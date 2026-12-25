import express from 'express';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import * as cases from '../controllers/investigateController.js';
import { protect, optionalProtect } from '../middleware/auth.js';
import { recentActivity } from '../services/audit.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 1, fieldSize: 100 },
}).single('file');
const runLimit = rateLimit({ windowMs: 60_000, limit: 10,
  message: { error: 'Too many investigations. Try again in one minute.' } });
const handle = fn => (req, res, next) => fn(req, res).catch(next);

router.param('id', (_req, res, next, id) => /^[a-f\d]{24}$/i.test(id) ? next() : res.sendStatus(404));
router.post('/investigate', runLimit, optionalProtect, handle(cases.investigate));
router.post('/investigate/document', runLimit, optionalProtect, upload, handle(cases.investigateDocument));
router.post('/approve/:id', runLimit, protect, upload, handle(cases.approveHitl));
router.get('/progress/:progressId', handle(cases.getProgress));
router.get('/activity', protect, recentActivity);
router.get('/history', protect, handle(cases.getHistory));
router.get('/history/:id', protect, handle(cases.getInvestigationById));
router.post('/history/:id/ask', runLimit, protect, handle(cases.askCase));
router.post('/history/:id/reviews', protect, handle(cases.reviewCase));
router.delete('/history/:id', protect, handle(cases.deleteInvestigation));
export default router;
