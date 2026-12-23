// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PlannerStatus } from '../../src/features/itinerary/PlannerStatus';

const base = { member: false, premiumLeft: 0, standardLeft: 0, next: null, resetsOn: '2027-01-01' };

describe('PlannerStatus', () => {
  it.each([
    ['first trips', { ...base, premiumLeft: 1, standardLeft: 5, next: 'premium' }, 'Premium Planner', '1 trip left on our best planner'],
    ['monthly trips', { ...base, standardLeft: 4, next: 'standard' }, 'Standard planner', '4 trips left this month'],
    ['a member', { ...base, member: true, premiumLeft: 30, next: 'premium' }, 'Premium Planner', '30 trips left this month'],
    ['none left', base, 'Standard planner', 'No trips left this month'],
  ] as const)('%s', (_, allowance, badge, title) => {
    render(<PlannerStatus allowance={allowance} />);
    expect(screen.getByText(badge)).toBeInTheDocument();
    expect(screen.getByText(title)).toBeInTheDocument();
  });

  it('says when new trips come', () => {
    render(<PlannerStatus allowance={base} />);
    expect(screen.getByText('You can plan new ones from January 1.')).toBeInTheDocument();
  });
});
