import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DashboardPage } from './DashboardPage';
import { AssessmentStatusResponse, BordaResponse, ElectionSummary } from '@/types';

const user = { id: 1, username: 'dm1', name: 'Ketua Panel', role: 'chair' };
vi.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
const mocks = vi.hoisted(() => ({ assessment: vi.fn(), borda: vi.fn(), status: vi.fn(), active: vi.fn(), calculate: vi.fn(), approve: vi.fn(), open: vi.fn(), vote: vi.fn() }));
vi.mock('@/services/api', () => ({
  isApiError: (err: unknown) => typeof err === 'object' && err !== null && 'status' in err,
  api: { getAssessmentStatus: mocks.assessment, getBordaResults: mocks.borda, getVotingStatus: mocks.status, getActiveElection: mocks.active, calculateBorda: mocks.calculate, approveDecision: mocks.approve, openVoting: mocks.open, vote: mocks.vote },
}));
const assessment: AssessmentStatusResponse = {
  all_finalized: true, total_panelists: 3,
  panel: [1, 2, 3].map((id) => ({ user_id: id, username: `dm${id}`, name: `Panel ${id}`, role: id === 1 ? 'chair' : 'member', is_finalized: true, finalized_at: null })),
};
const borda: BordaResponse = {
  total_points_distributed: 9876, dm_breakdown: {},
  rankings: [
    { candidate_id: 1, candidate_name: 'Kandidat A', rank: 1, borda_points: 6789, borda_value: 0.6, percentage: 60 },
    { candidate_id: 2, candidate_name: 'Kandidat B', rank: 2, borda_points: 3087, borda_value: 0.4, percentage: 40 },
  ],
};
const election: ElectionSummary = { id: 1, title: 'Pemilihan 2026', description: 'Siklus aktif', status: 'assessment', current_round: 0, created_by: 1, previous_session_id: null, created_at: '', updated_at: '', electorate_count: 3, round_count: 0, is_active: true, final_candidate: null, can_create_election: false };

beforeEach(() => {
  vi.resetAllMocks(); user.role = 'chair';
  mocks.assessment.mockResolvedValue({ success: true, data: assessment });
  mocks.borda.mockResolvedValue({ success: true, data: borda });
  mocks.active.mockResolvedValue({ success: true, data: election });
  mocks.status.mockResolvedValue({ success: true, data: { session_status: 'assessment', ratified_decision: null } });
});
async function ready() { await screen.findByTestId('active-cycle-banner'); }

describe('DashboardPage assessment and stored Borda', () => {
  it('reads stored results without calculating and hides raw point totals', async () => {
    render(<DashboardPage />); await ready();
    expect(screen.getByTestId('borda-preview')).toHaveTextContent('60%');
    expect(screen.queryByText(/6789|3087|9876|poin/)).not.toBeInTheDocument();
    expect(mocks.calculate).not.toHaveBeenCalled();
  });
  it('disables recalculation after the stored Borda result is loaded', async () => {
    render(<DashboardPage />); await ready();
    expect(screen.getByRole('button', { name: 'Hitung Borda' })).toBeDisabled();
    expect(mocks.calculate).not.toHaveBeenCalled();
  });
  it('waits for the chair to calculate when no stored result exists', async () => {
    mocks.borda.mockRejectedValue({ status: 409 });
    mocks.calculate.mockResolvedValue({ success: true, data: borda });
    render(<DashboardPage />); await ready();
    expect(mocks.calculate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hitung Borda' }));
    await screen.findByTestId('borda-preview');
    expect(mocks.calculate).toHaveBeenCalledTimes(1);
    expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.vote).not.toHaveBeenCalled();
  });
  it('ratifies the unique stored Borda leader without a second vote and reads back the decision', async () => {
    const decision = { candidate_name: 'Kandidat A', approved_by_name: 'Ketua Panel', approved_at: '2026-01-01', reason: 'Hasil Borda' };
    mocks.approve.mockResolvedValue({ success: true, data: decision });
    mocks.status.mockResolvedValueOnce({ success: true, data: { session_status: 'assessment', ratified_decision: null } }).mockResolvedValue({ success: true, data: { session_status: 'ratified', ratified_decision: decision } });
    render(<DashboardPage />); await ready();
    fireEvent.change(screen.getByLabelText('Alasan pengesahan'), { target: { value: 'Hasil Borda' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sahkan Hasil Borda' }));
    await screen.findByTestId('final-decision-banner');
    expect(mocks.approve).toHaveBeenCalledWith('Hasil Borda');
    expect(mocks.status).toHaveBeenCalledTimes(2);
    expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.vote).not.toHaveBeenCalled();
  });
  it('blocks arbitrary winners when the highest normalized Borda values tie', async () => {
    mocks.borda.mockResolvedValue({ success: true, data: { ...borda, rankings: borda.rankings.map((r) => ({ ...r, borda_value: 0.5, percentage: 50 })) } });
    render(<DashboardPage />); await ready();
    expect(screen.getByTestId('borda-tie')).toHaveTextContent('seri');
    expect(screen.queryByRole('button', { name: 'Sahkan Hasil Borda' })).not.toBeInTheDocument();
    expect(mocks.approve).not.toHaveBeenCalled();
  });
  it('keeps member access read-only', async () => {
    user.role = 'member'; render(<DashboardPage />); await ready();
    expect(screen.getByTestId('borda-preview')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hitung Borda' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sahkan Hasil Borda' })).not.toBeInTheDocument();
  });
  it('falls back to finalized users when completed_panelists is absent', async () => {
    render(<DashboardPage />); await ready();
    expect(screen.getByTestId('assessment-status')).toHaveTextContent('3/3 pengguna');
  });
  it('keeps public accounts out of assessment and Borda without asking for a vote', async () => {
    user.role = 'voter'; render(<DashboardPage />); await ready();
    expect(mocks.assessment).not.toHaveBeenCalled(); expect(mocks.borda).not.toHaveBeenCalled();
    expect(screen.queryByTestId('panel-table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voting-progress')).not.toBeInTheDocument();
  });
  it('preserves the active election creation link for the chair', async () => {
    mocks.active.mockResolvedValue({ success: true, data: { ...election, status: 'ratified', can_create_election: true } });
    render(<DashboardPage />); await ready();
    expect(screen.getByRole('link', { name: 'Buat Siklus Baru' })).toHaveAttribute('href', '/elections/new');
    expect(screen.queryByRole('button', { name: 'Hitung Borda' })).not.toBeInTheDocument();
  });
  it('shows calculation failure without inventing a result', async () => {
    mocks.borda.mockRejectedValue({ status: 409 }); mocks.calculate.mockRejectedValue(new Error('Perhitungan gagal'));
    render(<DashboardPage />); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Hitung Borda' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Perhitungan gagal');
    expect(screen.queryByTestId('borda-preview')).not.toBeInTheDocument();
  });
  it('disables calculation for unfinished assessment', async () => {
    mocks.assessment.mockResolvedValue({ success: true, data: { ...assessment, all_finalized: false } });
    render(<DashboardPage />); await ready();
    expect(screen.getByRole('button', { name: 'Hitung Borda' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Sahkan Hasil Borda' })).not.toBeInTheDocument();
  });
  it('counts completed users rather than assessment cells and removes current voting progress', async () => {
    mocks.assessment.mockResolvedValue({ success: true, data: { ...assessment, all_finalized: false, completed_panelists: 2, total_assessments: 12, panel: assessment.panel.map((p, i) => ({ ...p, is_finalized: i < 2 })) } });
    render(<DashboardPage />); await ready();
    expect(screen.getByTestId('assessment-status')).toHaveTextContent('2/3 pengguna');
    expect(screen.queryByTestId('voting-progress')).not.toBeInTheDocument();
    expect(screen.queryByText('Progres Voting')).not.toBeInTheDocument();
    expect(mocks.calculate).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.vote).not.toHaveBeenCalled();
  });
});
