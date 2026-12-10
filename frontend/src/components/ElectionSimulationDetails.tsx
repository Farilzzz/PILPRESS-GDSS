import React from 'react';
import type { AssessmentStatusResponse, BordaResponse, Candidate, Criterion, TopsisResponse } from '@/types';
import { getDmDisplayName } from '@/utils/dmIdentity';

/** Only the selected election snapshot is consumed; missing archives are never reconstructed. */
export interface ElectionSimulationSnapshot {
  criteria?: Criterion[];
  candidates?: (Candidate & { number?: number })[];
  assessment_status?: AssessmentStatusResponse | null;
  assessments?: { user_id: number; matrix: { candidate_id: number; candidate_name?: string; scores: Record<string, number | string> }[] }[];
  topsis_results?: { user_id: number; rankings: TopsisResponse['rankings'] }[];
  borda_result?: BordaResponse | null;
}

const missing = 'Tidak tersedia dalam arsip sesi ini.';
const Table: React.FC<{ headers: string[]; children: React.ReactNode }> = ({ headers, children }) => (
  <div className="overflow-x-auto rounded-lg border border-slate-200">
    <table className="w-full text-sm text-left">
      <thead className="bg-slate-50"><tr>{headers.map((header) => <th key={header} className="px-3 py-2 font-semibold">{header}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{children}</tbody>
    </table>
  </div>
);
const Cell: React.FC<{ children: React.ReactNode }> = ({ children }) => <td className="px-3 py-2">{children}</td>;

export const ElectionSimulationDetails: React.FC<{ snapshot: ElectionSimulationSnapshot }> = ({ snapshot }) => {
  const criteria = snapshot.criteria ?? [];
  const candidates = snapshot.candidates ?? [];
  const panel = snapshot.assessment_status?.panel ?? [];
  const candidateLabel = (id: number, name?: string) => {
    const index = candidates.findIndex((candidate) => candidate.id === id);
    return index < 0 ? (name ?? 'Kandidat tidak tersedia dalam arsip') : `#${candidates[index].candidate_number ?? candidates[index].number ?? index + 1} ${candidates[index].name}`;
  };
  return (
    <section className="space-y-5" aria-label="Detail simulasi historis">
      <h3 className="font-bold text-navy-800">Detail Simulasi</h3>
      <p className="text-sm text-slate-500">Data penilaian dan TOPSIS berasal dari sesi terpilih. Borda ditampilkan dari hasil yang telah dihitung dan disimpan.</p>
      <section data-testid="simulation-criteria" className="space-y-2">
        <h4 className="font-semibold text-navy-800">Kriteria Sesi</h4>
        {criteria.length ? <Table headers={['Kode', 'Kriteria', 'Tipe', 'Bobot']}>{criteria.map((criterion) => <tr key={criterion.id}><Cell>{criterion.code}</Cell><Cell>{criterion.name}</Cell><Cell>{criterion.type}</Cell><Cell>{criterion.weight}%</Cell></tr>)}</Table> : <p>{missing}</p>}
      </section>
      <section data-testid="simulation-candidates" className="space-y-2">
        <h4 className="font-semibold text-navy-800">Kandidat Sesi</h4>
        {candidates.length ? <ul className="text-sm space-y-1">{candidates.map((candidate) => <li key={candidate.id}>{candidateLabel(candidate.id)}</li>)}</ul> : <p>{missing}</p>}
      </section>
      <section data-testid="simulation-panel" className="space-y-2">
        <h4 className="font-semibold text-navy-800">Status Penilaian Panel</h4>
        {panel.length ? <Table headers={['Panel', 'Status', 'Waktu Selesai']}>{panel.map((member) => <tr key={member.user_id}><Cell>{getDmDisplayName(member.name)}</Cell><Cell>{member.is_finalized ? 'Selesai' : 'Belum selesai'}</Cell><Cell>{member.finalized_at ?? '—'}</Cell></tr>)}</Table> : <p>{missing}</p>}
      </section>
      <section data-testid="simulation-assessments" className="space-y-3">
        <h4 className="font-semibold text-navy-800">Matriks Penilaian Mentah per DM</h4>
        {snapshot.assessments?.length && criteria.length && candidates.length ? [...new Set(snapshot.assessments.map((assessment) => assessment.user_id))].map((userId) => <div key={userId} className="space-y-2">
          <h5 className="font-medium">{getDmDisplayName(panel.find((member) => member.user_id === userId)?.name ?? `DM ${userId}`)}</h5>
          <Table headers={['Kandidat', ...criteria.map((criterion) => criterion.code)]}>{candidates.map((candidate) => <tr key={candidate.id}><Cell>{candidateLabel(candidate.id)}</Cell>{criteria.map((criterion) => <Cell key={criterion.id}>{snapshot.assessments?.find((assessment) => assessment.user_id === userId)?.matrix.find((row) => row.candidate_id === candidate.id)?.scores[criterion.id] ?? '—'}</Cell>)}</tr>)}</Table>
        </div>) : <p>{missing}</p>}
      </section>
      <section data-testid="simulation-topsis" className="space-y-3">
        <h4 className="font-semibold text-navy-800">Hasil TOPSIS Sesi per DM</h4>
        {snapshot.topsis_results?.length ? snapshot.topsis_results.map((result) => <div key={result.user_id} className="space-y-2">
          <h5 className="font-medium">{getDmDisplayName(panel.find((member) => member.user_id === result.user_id)?.name ?? `DM ${result.user_id}`)}</h5>
          <Table headers={['Peringkat', 'Kandidat', 'D+', 'D−', 'Nilai Preferensi']}>{result.rankings.map((row) => <tr key={row.candidate_id}><Cell>{row.rank}</Cell><Cell>{candidateLabel(row.candidate_id, row.candidate_name)}</Cell><Cell>{row.d_plus ?? '—'}</Cell><Cell>{row.d_minus ?? '—'}</Cell><Cell>{row.final_score}</Cell></tr>)}</Table>
        </div>) : <p>{missing}</p>}
      </section>
      <section data-testid="simulation-borda" className="space-y-2">
        <h4 className="font-semibold text-navy-800">Hasil Borda Tersimpan</h4>
        {snapshot.borda_result?.rankings.length ? <Table headers={['Peringkat', 'Kandidat', 'Nilai Borda', 'Persentase']}>{snapshot.borda_result.rankings.map((row) => <tr key={row.candidate_id}><Cell>{row.rank}</Cell><Cell>{candidateLabel(row.candidate_id, row.candidate_name)}</Cell><Cell>{row.borda_value ?? '—'}</Cell><Cell>{row.percentage == null ? '—' : `${row.percentage}%`}</Cell></tr>)}</Table> : <p>{missing}</p>}
      </section>
      {snapshot.borda_result && Object.keys(snapshot.borda_result.dm_breakdown ?? {}).length > 0 && (
        <section data-testid="simulation-borda-dm" className="space-y-3">
          <h4 className="font-semibold text-navy-800">Kontribusi Peringkat Tiap DM</h4>
          {Object.entries(snapshot.borda_result.dm_breakdown).map(([userId, results]) => (
            <div key={userId} className="space-y-2">
              <h5 className="font-medium">{getDmDisplayName(panel.find((member) => member.user_id === Number(userId))?.name ?? `DM ${userId}`)}</h5>
              <Table headers={['Kandidat', 'Peringkat TOPSIS', 'Nilai Preferensi']}>
                {Object.entries(results).map(([candidateId, result]) => (
                  <tr key={candidateId}><Cell>{candidateLabel(Number(candidateId))}</Cell><Cell>{result.rank_position}</Cell><Cell>{result.score}</Cell></tr>
                ))}
              </Table>
            </div>
          ))}
        </section>
      )}
    </section>
  );
};
