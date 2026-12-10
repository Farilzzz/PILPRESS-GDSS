import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FinalDecisionPage } from './FinalDecisionPage';
import { ToastProvider } from '@/components/ui/Toast';
import { ApiError } from '@/services/api';
import { RatifiedDecision, VotingStatusResponse } from '@/types';

const statusMock = vi.fn();
const assessmentMock = vi.fn();
const finalDecisionMock = vi.fn();
const approveMock = vi.fn();
const electionMock = vi.fn();
const candidatesMock = vi.fn();
const criteriaMock = vi.fn();
const topsisMock = vi.fn();
const bordaMock = vi.fn();
const userState: { role: 'chair' | 'member' | 'voter' } = { role: 'chair' };

vi.mock('@/services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/api')>();
  return {
    ...actual,
    api: {
      getVotingStatus: () => statusMock(),
      getAssessmentStatus: () => assessmentMock(),
      getFinalDecision: () => finalDecisionMock(),
      approveDecision: (reason: string, tieCandidateId?: number) => tieCandidateId === undefined ? approveMock(reason) : approveMock(reason, tieCandidateId),
      getElection: () => electionMock(),
      getCandidates: () => candidatesMock(),
      getCriteria: () => criteriaMock(),
      getTopsisResults: () => topsisMock(),
      getBordaResults: () => bordaMock(),
    },
  };
});

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'dm1', name: 'DM Satu', role: userState.role },
  }),
}));

const baseStatus: VotingStatusResponse = {
  session_status: 'assessment',
  current_round: 0,
  is_voting_open: false,
  has_voted_this_round: false,
  votes_cast_in_round: 0,
  eligible_voters: 0,
  required_votes: 0,
  majority_threshold: 0,
  is_eligible: false,
  evaluation: null,
  ratified_decision: null,
  can_chair_open: false,
  can_chair_approve: false,
  electorate: [],
};

const ratifiedDecision: RatifiedDecision = {
  id: 10,
  session_id: 1,
  round_id: 2,
  candidate_id: 1,
  candidate_name: 'Kandidat A',
  vision: 'Visi A',
  mission: 'Misi A',
  total_votes: 2,
  percentage: 66.67,
  approved_by: 1,
  approved_by_name: 'DM Satu',
  reason: 'Konsensus panel tercapai.',
  approved_at: '2026-01-02T10:00:00Z',
  round_number: 2,
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>
          <FinalDecisionPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('FinalDecisionPage', () => {
  const borda = { total_points_distributed: 18, dm_breakdown: {}, rankings: [
    { candidate_id: 1, candidate_name: 'Kandidat Borda', borda_points: 999, borda_value: 0.6, percentage: 60, rank: 1 },
    { candidate_id: 2, candidate_name: 'Kandidat Lain', borda_points: 555, borda_value: 0.4, percentage: 40, rank: 2 },
  ] };
  beforeEach(() => {
    vi.resetAllMocks();
    userState.role = 'chair';
    finalDecisionMock.mockRejectedValue(new ApiError(404, 'Belum disahkan.'));
    bordaMock.mockResolvedValue({ success: true, data: borda });
    statusMock.mockResolvedValue({ success: true, data: baseStatus });
    assessmentMock.mockResolvedValue({ success: true, data: { total_panelists: 5, all_finalized: true, panel: [
      { user_id: 1, username: 'ketua', name: 'Ketua', role: 'chair', is_finalized: true },
    ] } });
  });
  it('Ketua mengesahkan langsung peringkat pertama Borda tanpa syarat voting', async () => {
    approveMock.mockImplementation(async () => {
      finalDecisionMock.mockResolvedValue({ success: true, data: ratifiedDecision });
      return { success: true, data: ratifiedDecision };
    });
    renderPage();
    const button = await screen.findByRole('button', { name: /Periksa dan Sahkan Keputusan/i });
    expect(screen.getByText('1 / 5 panelis')).toBeInTheDocument();
    expect(screen.queryByText(/Buka.*Voting|mayoritas|putaran ulang/i)).not.toBeInTheDocument();
    await userEvent.setup().click(button);
    await userEvent.setup().type(screen.getByLabelText(/Alasan Pengesahan/), '  Hasil konsensus  ');
    await userEvent.setup().click(screen.getByRole('button', { name: /^Sahkan Keputusan$/ }));
    await waitFor(() => expect(approveMock).toHaveBeenCalledWith('Hasil konsensus'));
    expect(await screen.findByText('Kandidat A')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(statusMock).not.toHaveBeenCalled();
  });
  it('keputusan metode Borda menampilkan persentase tersimpan bukan suara palsu', async () => {
    finalDecisionMock.mockResolvedValue({ success: true, data: { ...ratifiedDecision, decision_method: 'borda', round_id: null, total_votes: 0, percentage: '60.00' } });
    renderPage();
    expect(await screen.findByText('60.00%')).toBeInTheDocument();
    expect(screen.getByText('Persentase Borda Saat Pengesahan')).toBeInTheDocument();
    expect(screen.queryByText(/suara/i)).not.toBeInTheDocument();
  });
  it('memilih kandidat seri dengan alasan, tanpa voting ulang', async () => {
    bordaMock.mockResolvedValue({ success: true, data: { ...borda, rankings: borda.rankings.map((r) => ({ ...r, rank: 1 })) } });
    approveMock.mockResolvedValue({ success: true, data: ratifiedDecision });
    renderPage();
    const user = userEvent.setup();
    expect(await screen.findByText(/Peringkat pertama Borda seri/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Periksa dan Sahkan/ }));
    expect(screen.getByRole('button', { name: /^Sahkan Keputusan$/ })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText(/Kandidat hasil seri/), '2');
    await user.type(screen.getByLabelText(/Alasan Pengesahan/), 'Pertimbangan program kerja kandidat seri');
    await user.click(screen.getByRole('button', { name: /^Sahkan Keputusan$/ }));
    await waitFor(() => expect(approveMock).toHaveBeenCalledWith('Pertimbangan program kerja kandidat seri', 2));
  });
  it('anggota tidak mendapat aksi pengesahan dan angka Borda tidak menjadi suara', async () => {
    userState.role = 'member';
    renderPage();
    await screen.findByText('Hasil Borda Tersimpan');
    expect(screen.queryByRole('button', { name: /Sahkan/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/999|555|poin|suara/i)).not.toBeInTheDocument();
    expect(screen.getByText('0.6000')).toBeInTheDocument();
  });
  it('menampilkan keputusan historis asli walau hasil Borda berbeda atau gagal', async () => {
    finalDecisionMock.mockResolvedValue({ success: true, data: { ...ratifiedDecision, percentage: '66.67' } });
    bordaMock.mockRejectedValue(new ApiError(500, 'Borda gagal'));
    renderPage();
    expect(await screen.findByText('Kandidat A')).toBeInTheDocument();
    expect(screen.getByText('2 suara')).toBeInTheDocument();
    expect(screen.getByText('66.67%')).toBeInTheDocument();
    expect(screen.queryByText('Kandidat Borda')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sahkan/ })).not.toBeInTheDocument();
  });
  it('mempertahankan alasan dan modal ketika server menolak pengesahan lalu bisa dicoba ulang', async () => {
    approveMock.mockRejectedValueOnce(new ApiError(409, 'Snapshot berubah.')).mockResolvedValue({ success: true, data: ratifiedDecision });
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Periksa dan Sahkan/ }));
    expect(screen.getByRole('button', { name: /^Sahkan Keputusan$/ })).toBeDisabled();
    await user.type(screen.getByLabelText(/Alasan Pengesahan/), 'Alasan panel');
    await user.click(screen.getByRole('button', { name: /^Sahkan Keputusan$/ }));
    expect((await screen.findAllByText('Snapshot berubah.')).length).toBeGreaterThan(0);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText(/Alasan Pengesahan/)).toHaveValue('Alasan panel');
    await user.click(screen.getByRole('button', { name: /^Sahkan Keputusan$/ }));
    await waitFor(() => expect(approveMock).toHaveBeenCalledTimes(2));
  });
  it('409 Borda berarti belum dihitung dan tombol coba lagi hanya membaca', async () => {
    bordaMock.mockRejectedValue(new ApiError(409, 'Belum dihitung'));
    renderPage();
    expect(await screen.findByText('Menunggu Perhitungan Borda')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sahkan/ })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /Coba Lagi/ }));
    await waitFor(() => expect(bordaMock).toHaveBeenCalledTimes(2));
    expect(approveMock).not.toHaveBeenCalled();
  });
  it('menampilkan error keputusan nyata dan memblokir pengesahan', async () => {
    finalDecisionMock.mockRejectedValue(new ApiError(500, 'Keputusan gagal'));
    renderPage();
    expect(await screen.findByText('Data keputusan final gagal dimuat.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sahkan/ })).not.toBeInTheDocument();
  });

});
