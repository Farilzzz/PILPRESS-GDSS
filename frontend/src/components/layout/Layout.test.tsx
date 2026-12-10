import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Layout } from './Layout';
vi.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'dm1', name: 'Panel', role: 'chair' }, logout: vi.fn() }) }));
describe('Navigasi keputusan Borda', () => {
  it('menampilkan hasil Borda tanpa meminta voting kedua', () => {
    render(<MemoryRouter><Layout><p>Content</p></Layout></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Hasil Borda' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Voting$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keputusan' })).toBeInTheDocument();
  });
});
