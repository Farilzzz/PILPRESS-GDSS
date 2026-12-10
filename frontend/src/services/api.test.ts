import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from './api';

afterEach(() => vi.unstubAllGlobals());
describe('Borda manual API contract', () => {
  it('membaca dengan GET dan menghitung hanya melalui POST eksplisit', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { rankings: [] } }) });
    vi.stubGlobal('fetch', fetcher);
    const client = new ApiClient();
    await client.getBordaResults();
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/results/borda', expect.objectContaining({ method: 'GET' }));
    await client.calculateBorda();
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/results/borda/calculate', expect.objectContaining({ method: 'POST' }));
  });
});
