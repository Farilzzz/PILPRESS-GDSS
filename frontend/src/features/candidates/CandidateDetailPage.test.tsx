import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { CandidateDetailPage } from './CandidateDetailPage';
const mocks = vi.hoisted(() => ({ getCandidate: vi.fn(), getCandidates: vi.fn() }));
vi.mock('@/services/api', () => ({ api: mocks }));
describe('nomor detail kandidat', () => {
  it.each([undefined, 5])('menggunakan nomor sesi %s atau urutan daftar, bukan PK', async (number) => {
    mocks.getCandidate.mockResolvedValue({ success: true, data: { id: 82, number, name: 'Calon Arsip', vision: 'Visi' } });
    mocks.getCandidates.mockResolvedValue({ success: true, data: [{ id: 81 }, { id: 82 }] });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/candidates/82']}><Routes><Route path="/candidates/:id" element={<CandidateDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText(`Nomor ${number ?? 2}`)).toBeInTheDocument();
    expect(screen.queryByText('ID 82')).not.toBeInTheDocument();
  });
});
