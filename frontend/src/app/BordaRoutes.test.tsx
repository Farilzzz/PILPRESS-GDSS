import source from './App.tsx?raw';
import { describe, expect, it } from 'vitest';

describe('Legacy voting routes', () => {
  it('redirects all old ballot routes to the Borda workflow', () => {

    for (const path of ['/voting', '/voting/results', '/voting/revote']) {
      const route = source.split('\n').find(line => line.includes(`path="${path}"`));
      expect(route).toContain('Navigate to="/results/borda"');
      expect(route).toContain('ProtectedRoute');
    }
  });
});
