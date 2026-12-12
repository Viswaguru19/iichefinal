import { expect, test } from 'vitest';
import {
  executiveRoleCountsForProposalEc,
  normalizeProposalThresholds,
  proposalEcSatisfied,
} from '../lib/proposal-workflow-rules';

const approval = (role: string) => ({ approved: true, profiles: { executive_role: role } });

test('office bearer step needs the President or Vice President by default', () => {
  expect(normalizeProposalThresholds(null).proposal_ec_approval).toBe('president_or_vp');
  expect(executiveRoleCountsForProposalEc('president', 'president_or_vp')).toBe(true);
  expect(executiveRoleCountsForProposalEc('vice_president', 'president_or_vp')).toBe(true);
  expect(executiveRoleCountsForProposalEc('secretary', 'president_or_vp')).toBe(false);
  expect(proposalEcSatisfied('president_or_vp', [approval('secretary')])).toBe(false);
  expect(proposalEcSatisfied('president_or_vp', [approval('vice_president')])).toBe(true);
});
