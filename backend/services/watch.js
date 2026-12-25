import { audit } from './audit.js';
import Watch from '../models/Watch.js';
import { runInvestigationByAPI } from './aiServiceClient.js';
import { saveInvestigation } from '../controllers/investigateController.js';

export const DAY = 24 * 60 * 60 * 1000;

// Compare directed control links by name and share, never by transient graph IDs or positions.
export function snapshot({ graph, resolvedUbo, riskScore, sanctionsStatus }) {
  if (!graph?.nodes?.length || !Array.isArray(graph.edges) || !Number.isFinite(riskScore)) {
    throw new Error('Incomplete investigation');
  }
  const names = new Map(graph.nodes.map(n => [n.id, n.label]));
  const owners = graph.nodes.filter(n => n.tags?.includes('UBO')).map(n => n.label).sort();
  const control = e => e.relationship
    ? ['ownership', 'control'].includes(e.relationship)
    : e.source_doc !== 'Companies House API (Officers)' && e.label !== 'unknown_control';
  const links = graph.edges.filter(control).map(e =>
    [names.get(e.source), names.get(e.target), e.ownership_band ?? e.ownership_pct].join(' | ')
  ).sort();
  return {
    owner: owners.join(', ') || resolvedUbo || 'Unknown', links,
    score: riskScore, screening: sanctionsStatus || 'unavailable',
  };
}

export function compare(previous, current) {
  const summary = [];
  if (previous.owner !== current.owner) summary.push(`Owner: ${previous.owner} → ${current.owner}`);
  if (JSON.stringify(previous.links) !== JSON.stringify(current.links)) summary.push('Ownership links or shares changed');
  if (previous.score !== current.score) summary.push(`Risk: ${previous.score} → ${current.score}`);
  if (previous.screening !== current.screening) summary.push(`OFAC: ${previous.screening} → ${current.screening}`);
  return summary;
}

// A lease lets multiple Express workers share the queue and recover interrupted checks.
export async function checkWatch(filter) {
  const leaseUntil = new Date(Date.now() + 5 * 60_000);
  const watch = await Watch.findOneAndUpdate(
    { ...filter, leaseUntil: { $lte: new Date() } }, { $set: { leaseUntil } },
    { sort: { nextCheckAt: 1 }, new: true }
  ).lean();
  if (!watch) return false;

  const { _id, userId, crn } = watch;
  const claim = { _id, userId, leaseUntil };
  try {
    const result = await runInvestigationByAPI(crn);
    const current = snapshot({
      graph: result.graph, resolvedUbo: result.resolved_ubo,
      riskScore: result.risk_score, sanctionsStatus: result.sanctions_status,
    });
    const summary = compare(watch.snapshot, current);
    const now = new Date();
    const update = {
      $set: {
        checkedAt: now, nextCheckAt: new Date(Date.now() + DAY), leaseUntil: new Date(0),
        failed: false, snapshot: current, companyName: (result.graph.nodes.find(n => n.is_target) || result.graph.nodes[0]).label,
      },
    };
    if (summary.length && await Watch.exists(claim)) {
      const saved = await saveInvestigation(crn, result, 'api', userId);
      if (!saved) throw new Error('Unable to persist change');
      update.$set.caseId = saved._id;
      update.$push = { changes: { $each: [{ at: now, caseId: saved._id, summary }], $slice: -10 } };
    }
    const updated = await Watch.updateOne(claim, update);
    if (updated.matchedCount) await audit('watch.checked', userId, update.$set.caseId ?? watch.caseId);
    return true;
  } catch (error) {
    // Retain the last valid snapshot on provider or persistence failures.
    await Watch.updateOne(claim, { $set: {
      failed: true, nextCheckAt: new Date(Date.now() + DAY), leaseUntil: new Date(0),
    } });
    throw error;
  }
}
