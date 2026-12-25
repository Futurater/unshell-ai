import test from 'node:test';
import assert from 'node:assert/strict';
import { graphModel, layout, relationship, screeningLabel } from '../src/components/caseGraph.js';

const edge = (source, target) => ({ source, target, id: source + target });
const model = graphModel({
  nodes: ['F', 'A', 'B', 'C', 'D', 'E'].map(id => ({ id, is_target: id === 'A' })),
  edges: [edge('B','A'), edge('C','B'), edge('C','D'), edge('B','C'), edge('D','A'), edge('E','B')],
});

test('shortest control path includes target and terminates in a cycle', () => {
  assert.deepEqual(model.path('C').map(e => e.id), ['CB', 'BA']);
  assert.deepEqual([...model.loops].sort(), ['BC', 'CB']);
  assert.deepEqual(model.path('F'), []);
});

test('folding a branch retains shared parents and separate PDF components', () => {
  const { positions } = layout(model, new Set(['B']));
  assert.equal(positions.has('C'), true);
  assert.equal(positions.has('E'), false);
  assert.equal(positions.has('F'), true);
});

test('registry percentages stay in bands and PDF percentages remain exact', () => {
  const shares = { label: 'owns', ownership_pct: 37.5 };
  assert.equal(relationship(shares), 'owns · 37.5%');
  assert.equal(relationship({ ...shares, source_doc: 'Companies House API' }), 'owns · 25–50%');
  assert.equal(relationship({ ...shares, ownership_band: '25%–50% ownership' }), '25%–50% ownership');
});

test('historic records with no sanctions coverage do not appear clear', () => {
  assert.equal(screeningLabel({ sanctions_hit: false }), 'Unavailable');
  assert.equal(screeningLabel({ sanctions_hit: true }), 'Potential match');
  assert.equal(screeningLabel({ sanctions_status: 'pending' }), 'Owner unresolved');
});
