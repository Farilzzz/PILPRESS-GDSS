import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AssessmentOverviewPage } from './AssessmentOverviewPage';

vi.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { name: 'Panel', username: 'dm1', role: 'chair' } }) }));
vi.mock('./useAssessmentData', () => ({
  useMyAssessments: () => ({ data: { items: [{ candidate_id: 1, criterion_id: 1, score: 5 }], is_finalized: false } }),
  useAssessmentStatus: () => ({ data: { total_panelists: 3, all_finalized: false, panel: [
    { user_id: 1, name: 'One', username: 'dm1', role: 'chair', is_finalized: true, finalized_at: '2026-01-01' },
    { user_id: 2, name: 'Two', username: 'dm2', role: 'member', is_finalized: true, finalized_at: '2026-01-01' },
    { user_id: 3, name: 'Three', username: 'dm3', role: 'member', is_finalized: false },
  ] } }),
  useCandidates: () => ({ data: [{ id: 1 }, { id: 2 }] }),
  useCriteria: () => ({ data: [{ id: 1, code: 'C1', name: 'Test', weight: 100 }] }),
  useFinalizeAssessments: () => ({ mutateAsync: vi.fn() }),
}));

describe('Kelengkapan panel', () => {
  it('menghitung user yang telah finalisasi, bukan sel kriteria', () => {
    render(<MemoryRouter><AssessmentOverviewPage /></MemoryRouter>);
    expect(screen.getByText('User selesai menilai')).toBeInTheDocument();
    expect(screen.getByTestId('assessment-users')).toHaveTextContent('2/3 user');
    expect(screen.queryByText('Item yang terisi')).not.toBeInTheDocument();
    expect(screen.getByText('67%')).toBeInTheDocument();
  });
});
