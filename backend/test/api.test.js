import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import { selectFacts } from '../services/assistant.js';

test('assistant only returns validated, deduplicated evidence', () => {
  assert.deepEqual(selectFacts(['source', 'other'], [1, 1, -1, 'invention', 9]), ['other']);
});

test('live and archived cases, reviews, evidence, revocation and tenant boundaries',
  { skip: !process.env.TEST_MONGO_URI }, async t => {
    const provider = express();
    const sample = {
      risk_score: 18, risk_label: 'LOW_RISK', sanctions_status: 'pending', warnings: ['Incomplete'],
      action_required: 'Human Review', cumulative_vectors: ['STATUS'], is_dead_end: true,
      graph: { nodes: [{ id: 'a', label: 'Test Ltd' }], edges: [] },
    };
    provider.post('/investigate', (req, res) => res.json(sample));
    provider.post('/approve/:id', (req, res) => res.json({ ...sample, is_dead_end: false, sanctions_status: 'clear' }));
    provider.get('/progress/:id', (req, res) => res.json({ stage: 'Screening', percent: 75 }));
    async function listen(app) {
      const server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      t.after(() => server.close());
      return 'http://127.0.0.1:' + server.address().port;
    }
    process.env.AI_SERVICE_URL = await listen(provider);
    await mongoose.connect(process.env.TEST_MONGO_URI, { dbName: 'cases_' + randomUUID() });
    t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
    const { default: app } = await import('../app.js');
    const base = await listen(app) + '/api';
    function api(token, path, body, method = body ? 'POST' : 'GET') {
      const form = body instanceof FormData;
      return fetch(base + path, {
        method, headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(!form && { 'Content-Type': 'application/json' }) },
        body: form ? body : JSON.stringify(body),
      });
    }
    const create = async name => {
      const response = await api(null, '/auth/register', { name, email: name + '@example.com', password: randomUUID() });
      assert.equal(response.status, 201);
      return (await response.json()).token;
    };
    const a = await create('one');
    const b = await create('two');
    assert.equal((await api(a, '/investigate', { crn: '../' })).status, 400);
    assert.equal((await (await api(a, '/progress/' + randomUUID())).json()).percent, 75);
    const live = await (await api(a, '/investigate', { crn: '123' })).json();
    assert.equal(live.crn, '00000123');
    const path = '/history/' + live.saved_id;
    const saved = await (await api(a, path)).json();
    for (const key of Object.keys(sample)) assert.deepEqual(saved[key], sample[key]);
    assert.equal((await api(b, path)).status, 404);
    assert.equal((await api(b, path, undefined, 'DELETE')).status, 404);
    const note = { decision: 'escalated', text: 'Check parent' };
    assert.equal((await api(b, path + '/reviews', note)).status, 404);
    assert.equal((await api(a, path + '/reviews', { ...note, decision: 'approved' })).status, 404);
    assert.equal((await (await api(a, path + '/reviews', note)).json()).reviewStatus, 'escalated');
    const form = new FormData();
    form.append('file', new Blob(['%PDF-synthetic'], { type: 'application/pdf' }), 'proof.pdf');
    const approve = '/approve/' + live.saved_id;
    assert.equal((await api(b, approve, form)).status, 404);
    const updated = await (await api(a, approve, form)).json();
    assert.equal(updated.parent_id, live.saved_id);
    assert.notEqual(updated.saved_id, live.saved_id);
    assert.equal((await (await api(a, path)).json()).is_dead_end, true);
    assert.ok((await (await api(a, '/activity')).json()).events.some(e => e.event === 'case.supplemented'));
    await api(a, '/auth/logout', {});
    assert.equal((await api(a, path)).status, 401);
  });
