import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test, { before, after } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';

const graph = {
  nodes: [{ id: 'company', label: 'Example Ltd', is_target: true }, { id: 'holder', label: 'A Owner' }],
  edges: [{ source: 'holder', target: 'company', ownership_pct: 50 }],
};
const baseline = { graph, resolvedUbo: 'A Owner', riskScore: 10, sanctionsStatus: 'clear' };

const result = { graph, risk_score: 80, resolved_ubo: 'A Owner', sanctions_status: 'potential_match' };
if (process.env.TEST_MONGO_URI) {
  // Stub the registry provider before the Axios client is imported.
  const provider = express();
  provider.post('/investigate', (_req, res) => res.json(result));
  const srv = provider.listen(0, '127.0.0.1');
  before(async () => {
    if (!srv.listening) await once(srv, 'listening');
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:' + srv.address().port;
  });
  after(() => srv.close());
}

test('snapshot ignores graph ordering and layout but detects control, score and screening changes', async () => {
  const { snapshot, compare } = await import('../services/watch.js');
  const initial = snapshot(baseline);
  const shuffled = structuredClone(graph);
  shuffled.nodes.reverse();
  shuffled.nodes[0].position = { x: 80, y: 100 };
  assert.deepEqual(compare(initial, snapshot({ ...baseline, graph: shuffled })), []);
  shuffled.edges.push({ relationship: 'officer', source: 'holder', target: 'company' });
  assert.deepEqual(compare(initial, snapshot({ ...baseline, graph: shuffled })), []);
  shuffled.edges.push({ relationship: 'control', source: 'holder', target: 'company', ownership_pct: null });
  assert.equal(compare(initial, snapshot({ ...baseline, graph: shuffled })).length, 1);
  shuffled.edges.pop();
  shuffled.edges[0].ownership_pct = 75;
  const changed = snapshot({ ...baseline, graph: shuffled, riskScore: 70, sanctionsStatus: 'potential_match' });
  assert.deepEqual(compare(initial, changed), [
    'Ownership links or shares changed', 'Risk: 10 → 70', 'OFAC: clear → potential_match',
  ]);
  assert.throws(() => snapshot({ graph: { nodes: [] } }), /Incomplete/);
});

// CI can provide a local Mongo service. Never touch the user's configured application database.
test('watchlist is scoped, idempotent and persists changes only', { skip: !process.env.TEST_MONGO_URI }, async t => {
  const { default: workspace } = await import('../routes/workspace.js');
  const { generateToken } = await import('../middleware/auth.js');
  const { default: User } = await import('../models/User.js');
  const { default: Watch } = await import('../models/Watch.js');
  const { default: Investigation } = await import('../models/Investigation.js');
  await mongoose.connect(process.env.TEST_MONGO_URI, { dbName: 'watch_test_' + randomUUID() });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await Watch.init();

  const app = express();
  app.use(express.json(), workspace);
  const srv = app.listen(0, '127.0.0.1');
  t.after(() => srv.close());
  await once(srv, 'listening');
  const users = await Promise.all(['one', 'two'].map(name =>
    User.create({ name, email: name + '@example.com', password: randomUUID() })));
  const [a, b] = users.map(generateToken);
  const crn = '00000123';
  await Investigation.create({ ...baseline, userId: users[0]._id, crn });
  const api = (token, path = '', method = 'GET') => fetch(`http://127.0.0.1:${srv.address().port}/${path}`, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify({ crn }) : undefined,
  });
  assert.equal((await api(b, 'watch', 'POST')).status, 409);
  assert.equal((await api(a, 'watch', 'POST')).status, 200);
  assert.equal((await api(a, 'watch', 'POST')).status, 200);
  assert.equal(await Watch.countDocuments(), 1);
  assert.equal((await api(b, 'watch/' + crn, 'DELETE')).status, 200);
  assert.equal((await (await api(b)).json()).watches.length, 0);
  assert.equal((await api(b, 'watch/' + crn + '/check', 'POST')).status, 409);

  const check = () => api(a, 'watch/' + crn + '/check', 'POST');
  const { checkWatch } = await import('../services/watch.js');
  const due = { nextCheckAt: { $lte: new Date() } };
  assert.equal(await checkWatch(due), false);
  await Watch.updateOne({ crn }, { nextCheckAt: new Date(0) });
  const workers = await Promise.all([checkWatch(due), checkWatch(due)]);
  assert.deepEqual(workers.sort(), [false, true]);
  assert.equal((await check()).status, 200);
  const listing = await (await api(a)).json();
  assert.deepEqual(listing.counts, { all: 2, high: 1, pending: 1, sanctions: 1 });
  assert.equal(listing.watches[0].changes.length, 1);
  assert.equal((await (await api(b)).json()).counts.all, 0);
  result.graph = null;
  assert.equal((await check()).status, 502);
  const failed = await Watch.findOne();
  assert.equal(failed.failed, true);
  assert.equal(failed.snapshot.score, 80);
  assert.equal((await api(a, 'watch/' + crn, 'DELETE')).status, 200);
  assert.equal(await Watch.countDocuments(), 0);
});
