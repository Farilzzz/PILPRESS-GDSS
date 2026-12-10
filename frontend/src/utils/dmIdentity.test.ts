import { describe, it, expect } from 'vitest';
import { getDmDisplayName, getDmPositionLabel, DM_IDENTITY } from './dmIdentity';

describe('dmIdentity', () => {
  it('maps usernames to display names', () => {
    expect(getDmDisplayName('dm1')).toBe('Perwakilan MPR');
    expect(getDmDisplayName('dm2')).toBe('Perwakilan DPR');
    expect(getDmDisplayName('dm3')).toBe('Utusan Daerah');
  });

  it('maps legacy DB names from API responses', () => {
    expect(getDmDisplayName('Ketua Panel')).toBe('Perwakilan MPR');
    expect(getDmDisplayName('Anggota Panel 1')).toBe('Perwakilan DPR');
    expect(getDmDisplayName('Anggota Panel 2')).toBe('Utusan Daerah');
  });

  it('uses username from object over name', () => {
    expect(getDmDisplayName({ username: 'dm1', name: 'Old Name' })).toBe('Perwakilan MPR');
  });

  it('uses user ID fallback for approved_by fields', () => {
    expect(getDmDisplayName({ approved_by: 2, name: 'DM Dua' })).toBe('Perwakilan DPR');
  });

  it('falls back to original name for non-DM users', () => {
    expect(getDmDisplayName({ username: 'voter1', name: 'Test Voter' })).toBe('Test Voter');
    expect(getDmDisplayName('Pemilih Satu')).toBe('Pemilih Satu');
  });

  it('uses fallback for missing identity', () => {
    expect(getDmDisplayName(null, 'Pengguna')).toBe('Pengguna');
    expect(getDmDisplayName(undefined, '—')).toBe('—');
  });

  it('maps positions', () => {
    expect(getDmPositionLabel('dm1')).toBe('Ketua Panel');
    expect(getDmPositionLabel('dm2')).toBe('Anggota Panel 1');
    expect(getDmPositionLabel('dm3')).toBe('Anggota Panel 2');
  });

  it('has correct display names in constant', () => {
    expect(DM_IDENTITY.dm1.displayName).toBe('Perwakilan MPR');
    expect(DM_IDENTITY.dm2.displayName).toBe('Perwakilan DPR');
    expect(DM_IDENTITY.dm3.displayName).toBe('Utusan Daerah');
  });
});
