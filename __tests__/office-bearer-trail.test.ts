import { expect, test } from 'vitest';
import { buildEventApprovalSteps } from '../components/events/EventApprovalTrail';

test('office bearer proposal shows the proposer as the office bearer approval', () => {
  const steps = buildEventApprovalSteps({
    status: 'pending_faculty_approval',
    committee_id: 'c1',
    proposer: { name: 'Sayuj', executive_role: 'secretary', is_faculty: false, committee_members: [] },
  });
  expect(steps.map((s) => [s.role, s.done, s.name])).toEqual([
    ['Office bearers', true, 'Sayuj'],
    ['Faculty', false, undefined],
  ]);
});

test('executive proposal keeps office bearers pending', () => {
  const steps = buildEventApprovalSteps({
    status: 'pending_ec_approval',
    committee_id: 'c1',
    proposer: { name: 'Gobika', committee_members: [{ committee_id: 'c1', position: 'head' }] },
  });
  expect(steps.map((s) => [s.role, s.done])).toEqual([
    ['Office bearers', false],
    ['Faculty', false],
  ]);
});
