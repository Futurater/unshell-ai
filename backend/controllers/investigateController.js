import { askModel } from '../services/assistant.js';
import Watch from '../models/Watch.js';
import mongoose from 'mongoose';
import Investigation from '../models/Investigation.js';
import { audit } from '../services/audit.js';
import * as ai from '../services/aiServiceClient.js';

export function normalizeCrn(value) {
  if (typeof value !== 'string') return null;
  const crn = value.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{1,8}$/.test(crn)) return crn.padStart(8, '0');
  return /^(?:[A-Z]\d{7}|[A-Z]{2}[A-Z0-9]{6})$/.test(crn) ? crn : null;
}

// Keep API and case archive representations in one place. Guest uploads are transient.
export async function saveInvestigation(crn, result, source = 'api', userId, userEmail, parentId) {
  if (!userId) return null;
  const doc = await Investigation.create({
    crn, source, userId, userEmail, parentId,
    companyName: result.graph?.nodes?.find(n => n.is_target)?.label ?? result.graph?.nodes?.[0]?.label,
    riskScore: result.risk_score,
    riskLabel: result.risk_label,
    verdict: result.action_required ?? result.verdict,
    resolvedUbo: result.resolved_ubo,
    sanctionsHit: result.sanctions_hit,
    sanctionsStatus: result.sanctions_status,
    sanctionsDetail: result.sanctions_detail,
    status: result.status,
    confidenceScore: result.confidence_score,
    documentType: result.document_type, warnings: result.warnings, extractionConfidence: result.extraction_confidence,
    pdfVerified: result.pdf_verified,
    uboType: result.ubo_type,
    officers: result.officers,
    isDeadEnd: result.is_dead_end,
    graph: result.graph,
    cumulativeVectors: result.cumulative_vectors ?? result.flags,
    fatalFlags: result.fatal_flags,
    stats: result.stats,
  });
  await audit(parentId ? 'case.supplemented' : 'case.created', userId, doc._id);
  return doc;
}

export function caseResult(doc) {
  return {
    crn: doc.crn, source: doc.source, status: doc.status ?? 'review_required',
    thread_id: String(doc._id), saved_id: doc._id, saved_at: doc.createdAt,
    parent_id: doc.parentId, reviews: doc.reviews ?? [], reviewStatus: doc.reviewStatus ?? 'pending',
    risk_score: doc.riskScore ?? null,
    risk_label: doc.sanctionsStatus ? doc.riskLabel : 'LEGACY_SCORE',
    action_required: doc.sanctionsStatus ? doc.verdict : 'Human Review',
    confidence_score: doc.confidenceScore,
    document_type: doc.documentType, warnings: doc.warnings ?? [], extraction_confidence: doc.extractionConfidence,
    pdf_verified: doc.pdfVerified,
    ubo_type: doc.uboType,
    officers: doc.officers ?? [],
    resolved_ubo: doc.resolvedUbo,
    sanctions_hit: doc.sanctionsHit ?? false,
    sanctions_status: doc.sanctionsStatus ?? (doc.sanctionsHit ? 'potential_match' : 'unavailable'),
    sanctions_detail: doc.sanctionsDetail ?? '',
    is_dead_end: doc.isDeadEnd ?? false,
    fatal_flags: doc.fatalFlags ?? [],
    cumulative_vectors: doc.cumulativeVectors?.length ? doc.cumulativeVectors : (doc.flags ?? []),
    graph: doc.graph ?? { nodes: [], edges: [] },
    stats: doc.stats ?? {},
  };
}

const validProgress = id => /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);
export async function getProgress(req, res) {
  if (!validProgress(req.params.progressId)) return res.sendStatus(400);
  try {
    const { stage, percent } = await ai.progress(req.params.progressId);
    res.json({ stage, percent });
  } catch {
    res.sendStatus(204);
  }
}

function providerError(res, error) {
  const status = error.response?.status;
  if ([400, 404, 422].includes(status)) {
    return res.status(status).json({ error: 'Unable to resolve this company or extract evidence. Check your input.' });
  }
  if (status === 429) return res.status(429).json({ error: 'Registry busy. Please try again later.' });
  if (status === 504 || error.code === 'ECONNABORTED') {
    return res.status(504).json({ error: 'The investigation timed out. Try again later.' });
  }
  return res.status(502).json({ error: 'Investigation service unavailable. Please try again later.' });
}

async function run(req, res, source, parent) {
  const id = req.get('X-Progress-Id');
  const progressId = validProgress(id) ? id : undefined;
  let crn = parent?.crn;
  let result;
  try {
    if (parent || source === 'document') {
      if (req.file?.buffer.subarray(0, 5).toString() !== '%PDF-') {
        return res.status(400).json({ error: 'Attach a valid PDF file.' });
      }
      const { buffer, originalname } = req.file;
      const filename = originalname.replace(/[\r\n"]/g, '_').slice(0, 150);
      result = parent
        ? await ai.resumeInvestigation(String(parent._id), buffer, filename, caseResult(parent), progressId)
        : await ai.runInvestigationByDocument(buffer, filename, progressId);
      crn ||= result.crn || filename;
    } else {
      crn = normalizeCrn(req.body?.crn);
      if (!crn) return res.status(400).json({ error: 'Invalid UK company number.' });
      result = await ai.runInvestigationByAPI(crn, progressId);
    }
    if (!Array.isArray(result.graph?.nodes) || !Array.isArray(result.graph?.edges)) {
      throw new Error('Invalid graph response');
    }
  } catch (error) {
    return providerError(res, error);
  }
  const saved = await saveInvestigation(crn, result, source, req.user?._id, req.user?.email, parent?._id);
  res.json({ ...result, crn, source, saved_id: saved?._id ?? null, saved_at: saved?.createdAt ?? null,
    thread_id: saved ? String(saved._id) : result.thread_id, parent_id: parent?._id });
}

export const investigate = (req, res) => run(req, res, 'api');
export const investigateDocument = (req, res) => run(req, res, 'document');

function owned(req) {
  return { _id: req.params.id, userId: req.user._id };
}

export async function approveHitl(req, res) {
  const parent = await Investigation.findOne(owned(req)).lean();
  if (!parent) return res.sendStatus(404);
  if (!parent.isDeadEnd) return res.status(409).json({ error: 'This case is not awaiting evidence.' });
  return run(req, res, parent.source, parent);
}

export async function getHistory(req, res) {
  const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 20, 100));
  const skip = Math.max(parseInt(req.query.skip, 10) || 0, 0);
  const filter = { userId: req.user._id };
  const [investigations, total] = await Promise.all([
    Investigation.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .select('crn companyName riskScore riskLabel source reviewStatus sanctionsStatus createdAt').lean(),
    Investigation.countDocuments(filter),
  ]);
  res.json({ total, skip, limit, investigations });
}

export async function getInvestigationById(req, res) {
  const doc = await Investigation.findOne(owned(req)).lean();
  if (!doc) return res.sendStatus(404);
  await audit('case.opened', req.user._id, doc._id);
  res.json(caseResult(doc));
}

export async function reviewCase(req, res) {
  const { decision, text } = req.body ?? {};
  if (!['note', 'approved', 'escalated', 'rejected'].includes(decision) ||
      typeof text !== 'string' || !text.trim() || text.length > 2000) {
    return res.status(400).json({ error: 'Include a review note of 1–2,000 characters.' });
  }
  const update = { $push: { reviews: { decision, text: text.trim() } } };
  if (decision !== 'note') update.$set = { reviewStatus: decision };
  const filter = owned(req);
  if (decision === 'approved') Object.assign(filter, {
    sanctionsStatus: 'clear', sanctionsHit: { $ne: true }, isDeadEnd: { $ne: true },
  });
  const doc = await Investigation.findOneAndUpdate(filter, update, { new: true, runValidators: true }).lean();
  if (!doc) return res.status(404).json({ error: 'Case unavailable or screening incomplete.' });
  await audit('case.' + decision, req.user._id, doc._id);
  res.json(caseResult(doc));
}

export async function deleteInvestigation(req, res) {
  if (await Watch.exists({ userId: req.user._id, caseId: req.params.id })) {
    return res.status(409).json({ error: 'Remove this company from your watchlist first.' });
  }
  const doc = await Investigation.findOneAndDelete(owned(req));
  if (!doc) return res.sendStatus(404);
  await audit('case.deleted', req.user._id, doc._id);
  res.json({ success: true });
}

export async function askCase(req, res) {
  const { question } = req.body ?? {};
  if (!process.env.ASSISTANT_API_KEY) return res.status(503).json({ error: 'Gemini is not configured.' });
  if (typeof question !== 'string' || !question.trim() || question.length > 500) {
    return res.status(400).json({ error: 'Ask a question of up to 500 characters.' });
  }
  const doc = await Investigation.findOne(owned(req)).lean();
  if (!doc) return res.sendStatus(404);
  try {
    const facts = await askModel(doc, question.trim());
    await audit('case.assistant', req.user._id, doc._id);
    res.json({ facts });
  } catch {
    res.status(502).json({ error: 'Gemini is unavailable.' });
  }
}
