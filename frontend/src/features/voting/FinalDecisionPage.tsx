import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Trophy, CheckCircle2, RefreshCw, AlertTriangle, ShieldCheck } from 'lucide-react';
import { api, describeApiError, isApiError } from '@/services/api';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { getDmDisplayName } from '@/utils/dmIdentity';

export const FinalDecisionPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const toast = useToast();
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [reason, setReason] = useState('');
  const [tieCandidateId, setTieCandidateId] = useState<number | null>(null);
  const decisionQuery = useQuery({
    queryKey: ['decisions', 'final'],
    queryFn: async () => {
      const res = await api.getFinalDecision();
      if (res.success && res.data) return res.data;
      throw new Error(res.message || 'Gagal memuat keputusan final');
    }, retry: false,
  });
  const bordaQuery = useQuery({
    queryKey: ['results', 'borda'],
    queryFn: async () => {
      const res = await api.getBordaResults();
      if (res.success && res.data) return res.data;
      throw new Error(res.message || 'Gagal memuat hasil Borda');
    }, retry: false,
  });
  const statusQuery = useQuery({
    queryKey: ['assessments', 'status'],
    queryFn: async () => {
      const res = await api.getAssessmentStatus();
      if (res.success && res.data) return res.data;
      throw new Error(res.message || 'Gagal memuat status penilaian');
    }, retry: false,
  });
  const decision = decisionQuery.data;
  const isBordaDecision = (decision as (typeof decision & { decision_method?: string }))?.decision_method === 'borda';
  const leaders = bordaQuery.data?.rankings.filter((r) => r.rank === 1) ?? [];
  const uniqueTop = leaders.length === 1;
  const decisionMissing = isApiError(decisionQuery.error) && decisionQuery.error.status === 404;
  const decisionFailure = decisionQuery.error && !decisionMissing;
  // A 404 is the expected pre-approval state, not a failed prerequisite.
  const approvalReady = user?.role === 'chair' && leaders.length > 0 && !decision && !decisionFailure && !bordaQuery.isError && !decisionQuery.isPending && !bordaQuery.isFetching;
  const approve = useMutation({
    mutationFn: async () => {
      const res = await api.approveDecision(reason.trim(), uniqueTop ? undefined : tieCandidateId ?? undefined);
      if (res.success) return res.data;
      throw new Error(res.message || 'Gagal mengesahkan keputusan');
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['decisions', 'final'] });
      client.invalidateQueries({ queryKey: ['decisions', 'history'] });
      client.invalidateQueries({ queryKey: ['elections'] });
      setShowApproveModal(false); setReason(''); setTieCandidateId(null);
      toast.success('Keputusan final berhasil disahkan.', 'Hasil resmi kini dapat dilihat pada halaman ini.');
    },
    onError: (error) => toast.error('Pengesahan keputusan gagal.', describeApiError(error, 'Gagal mengesahkan keputusan.')),
  });
  const retrying = decisionQuery.isFetching || bordaQuery.isFetching || statusQuery.isFetching;
  const retry = async () => {
    const results = await Promise.all([decisionQuery.refetch(), bordaQuery.refetch(), statusQuery.refetch()]);
    const error = results.map((r) => r.error).find((e) => e && !(isApiError(e) && [404, 409].includes(e.status)));
    if (error) toast.error('Gagal memuat status keputusan.', describeApiError(error, 'Silakan coba lagi.'));
    else toast.info('Status keputusan diperbarui.', 'Data terbaru berhasil dimuat dari server.');
  };
  const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-navy-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-navy-900 disabled:cursor-not-allowed disabled:opacity-60';
  const completed = statusQuery.data?.panel.filter((p) => p.is_finalized).length ?? 0;
  const total = statusQuery.data?.total_panelists ?? statusQuery.data?.panel.length ?? 0;
  const bordaMissing = isApiError(bordaQuery.error) && bordaQuery.error.status === 409;
  return <div className="space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-navy-800">Keputusan Final</h1><p className="mt-1 text-sm text-slate-500">Pengesahan langsung hasil konsensus Borda oleh Ketua Panel.</p></div>
      <button type="button" className={buttonClass} disabled={retrying} onClick={retry}><RefreshCw className="h-4 w-4" />{retrying ? 'Memuat...' : 'Coba Lagi'}</button>
    </header>
    {decisionQuery.isLoading ? <p role="status">Memuat keputusan final...</p> : decision ? <>
      <section className="overflow-hidden rounded-xl border-2 border-gold-accent bg-gradient-to-br from-gold-accent to-amber-500 shadow-xl">
        <div className="flex items-center justify-between bg-navy-800 px-8 py-6 text-white"><div><p className="text-sm font-semibold text-gold-accent">Keputusan Telah Disahkan</p><h2 className="text-3xl font-bold">Calon Presiden Terpilih</h2></div><Trophy className="h-12 w-12 text-gold-accent" /></div>
        <div className="space-y-4 px-8 py-6 text-navy-800"><h3 className="text-4xl font-extrabold">{decision.candidate_name}</h3>{decision.vision && <p><strong>Visi: </strong>{decision.vision}</p>}{decision.mission && <p><strong>Misi: </strong>{decision.mission}</p>}
          {isBordaDecision && decision.percentage != null && <div><p className="text-sm font-semibold">Persentase Borda Saat Pengesahan</p><p className="text-2xl font-bold">{Number(decision.percentage).toFixed(2)}%</p></div>}
          {!isBordaDecision && decision.total_votes != null && decision.total_votes > 0 && <div><p className="text-sm font-semibold">Perolehan Suara Historis</p><p className="text-2xl font-bold">{decision.total_votes} suara</p>{decision.percentage != null && <p>{Number(decision.percentage).toFixed(2)}%</p>}<p className="text-xs">Data keputusan resmi tersimpan, bukan konversi hasil Borda saat ini.</p></div>}
        </div>
      </section>
      <section className="rounded-xl border border-slate-100 bg-white p-6 shadow"><h2 className="mb-4 font-bold text-navy-800">Detail Pengesahan</h2><dl className="space-y-3 text-sm"><div><dt className="text-slate-600">Disahkan oleh</dt><dd className="font-semibold text-navy-800">{getDmDisplayName({ name: decision.approved_by_name, approved_by: decision.approved_by })}</dd></div><div><dt className="text-slate-600">Waktu Pengesahan</dt><dd>{new Date(decision.approved_at.replace(' ', 'T')).toLocaleString('id-ID')}</dd></div><div><dt className="text-slate-600">Alasan Pengesahan</dt><dd className="mt-2 rounded-lg bg-slate-50 p-4">{decision.reason}</dd></div></dl></section>
    </> : decisionFailure ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700"><p>Data keputusan final gagal dimuat.</p><p>{describeApiError(decisionQuery.error, 'Gagal memuat keputusan final.')}</p></div> : <section className="rounded-xl border border-slate-200 bg-white p-6"><h2 className="flex items-center gap-2 font-semibold text-navy-800"><ShieldCheck className="h-5 w-5" />Keputusan belum disahkan</h2><p className="mt-2 text-sm text-slate-600">Ketua Panel mengesahkan kandidat peringkat pertama tunggal dari hasil Borda yang sudah disimpan. Kandidat belum menjadi keputusan resmi sebelum pengesahan berhasil.</p></section>}
    {!decision && <>
      <section className="rounded-xl border border-slate-100 bg-white p-6 shadow"><h2 className="mb-3 font-bold text-navy-800">Status Panelis</h2>{statusQuery.data ? <p>{completed} / {total} panelis</p> : statusQuery.isLoading ? <p>Memuat status panelis...</p> : <p role="alert" className="text-red-700">{describeApiError(statusQuery.error, 'Status panelis tidak dapat dimuat.')}</p>}</section>
      {bordaQuery.isLoading ? <p role="status">Memuat hasil Borda tersimpan...</p> : bordaMissing ? <section className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900"><h2 className="font-bold">Menunggu Perhitungan Borda</h2><p>Hasil Borda belum tersedia. Selesaikan finalisasi penilaian, lalu Ketua Panel menekan Hitung Borda di halaman hasil Borda.</p></section> : bordaQuery.error ? <div role="alert" className="rounded-xl bg-red-50 p-6 text-red-700"><AlertTriangle className="h-5 w-5" />{describeApiError(bordaQuery.error, 'Gagal memuat hasil Borda.')}</div> : <>
        <section className="overflow-hidden rounded-xl border border-slate-100 bg-white shadow"><h2 className="px-5 py-4 font-bold text-navy-800">Hasil Borda Tersimpan</h2><div className="overflow-x-auto"><table className="w-full min-w-[28rem] text-sm"><thead className="bg-slate-50 text-left text-slate-600"><tr>{['Peringkat', 'Kandidat', 'Nilai Borda', 'Persentase'].map((label) => <th key={label} className="px-5 py-3">{label}</th>)}</tr></thead><tbody>{[...(bordaQuery.data?.rankings ?? [])].sort((a,b) => a.rank - b.rank).map((r) => <tr key={r.candidate_id} className={r.rank === 1 ? 'bg-amber-50' : ''}><td className="px-5 py-3">{r.rank}</td><td className="px-5 py-3 font-semibold">{r.candidate_name}</td><td className="px-5 py-3 font-mono">{r.borda_value.toFixed(4)}</td><td className="px-5 py-3 font-mono">{r.percentage.toFixed(2)}%</td></tr>)}</tbody></table></div></section>
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">{leaders.length > 1 ? 'Peringkat pertama Borda seri. Ketua Panel dapat memilih salah satu kandidat seri dengan alasan tertulis; ini bukan voting ulang.' : uniqueTop ? 'Menunggu Pengesahan Ketua Panel' : 'Belum ada kandidat peringkat pertama. Pengesahan belum dapat dilakukan.'}</p>
      </>}
      {approvalReady && <button type="button" className="inline-flex items-center gap-2 rounded-lg bg-gold-accent px-5 py-2.5 font-semibold text-navy-800" onClick={() => { approve.reset(); setShowApproveModal(true); }}><CheckCircle2 className="h-5 w-5" />Periksa dan Sahkan Keputusan</button>}
    </>}
    <nav className="flex flex-wrap gap-3"><button type="button" className={buttonClass} onClick={() => navigate('/results/borda')}>Lihat Hasil Borda</button><button type="button" className={buttonClass} onClick={() => navigate('/decisions/history')}>Lihat Riwayat Lengkap</button><button type="button" className={buttonClass} onClick={() => navigate('/dashboard')}>Kembali ke Dashboard</button></nav>
    {showApproveModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div role="dialog" aria-modal="true" aria-labelledby="approve-title" aria-busy={approve.isPending} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
      <h3 id="approve-title" className="mb-2 text-xl font-bold text-navy-800">Sahkan Keputusan Final</h3><p className="mb-4 text-sm text-slate-600">{uniqueTop ? `Anda mengesahkan ${leaders[0].candidate_name} berdasarkan hasil Borda tersimpan.` : 'Hasil Borda seri. Ketua Panel memilih satu kandidat seri dengan alasan tertulis, tanpa voting ulang.'}</p>
      {!uniqueTop && <label htmlFor="tie-candidate" className="mb-3 block text-sm font-semibold text-navy-800">Kandidat hasil seri *<select id="tie-candidate" className="mt-2 block w-full rounded-lg border border-slate-300 p-2" value={tieCandidateId ?? ''} onChange={(event) => setTieCandidateId(event.target.value ? Number(event.target.value) : null)} disabled={approve.isPending}><option value="">Pilih kandidat seri</option>{leaders.map((leader) => <option key={leader.candidate_id} value={leader.candidate_id}>{leader.candidate_name}</option>)}</select></label>}
      <label htmlFor="approve-reason" className="mb-2 block text-sm font-semibold text-navy-800">Alasan Pengesahan *</label><textarea id="approve-reason" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} disabled={approve.isPending} className="w-full rounded-lg border border-slate-300 px-4 py-3" />
      {approve.error && <p role="alert" className="my-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{describeApiError(approve.error, 'Gagal mengesahkan keputusan.')}</p>}
      <div className="mt-4 flex gap-3"><button type="button" className={buttonClass} disabled={approve.isPending} onClick={() => { setShowApproveModal(false); setReason(''); setTieCandidateId(null); }}>Batal</button><button type="button" className={buttonClass} disabled={approve.isPending || !approvalReady || (uniqueTop ? !reason.trim() : tieCandidateId === null || reason.trim().length < 20)} onClick={() => { if (approvalReady && !approve.isPending && (uniqueTop ? Boolean(reason.trim()) : tieCandidateId !== null && reason.trim().length >= 20)) approve.mutate(); }}>{approve.isPending ? 'Mengesahkan...' : 'Sahkan Keputusan'}</button></div>
    </div></div>}
  </div>;
};
