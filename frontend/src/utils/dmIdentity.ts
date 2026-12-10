export const DM_IDENTITY: Record<string, { displayName: string; position: string }> = {
  dm1: { displayName: 'Perwakilan MPR', position: 'Ketua Panel' },
  dm2: { displayName: 'Perwakilan DPR', position: 'Anggota Panel 1' },
  dm3: { displayName: 'Utusan Daerah', position: 'Anggota Panel 2' },
};

/** Legacy DB names from seed.sql — mapped to new display names at presentation layer only. */
const LEGACY_NAME_MAP: Record<string, string> = {
  'Ketua Panel': 'Perwakilan MPR',
  'Anggota Panel 1': 'Perwakilan DPR',
  'Anggota Panel 2': 'Utusan Daerah',
};

/** Map user IDs (1/2/3) to usernames for DM identity resolution. */
const USER_ID_MAP: Record<string, string> = {
  '1': 'dm1',
  '2': 'dm2',
  '3': 'dm3',
};

export type DmSource =
  | { username?: string | null; name?: string | null; user_id?: number | null; dm_user_id?: number | null; approved_by?: number | null }
  | string
  | null
  | undefined;

export const getDmDisplayName = (source: DmSource, fallback = 'Pengguna'): string => {
  if (!source) return fallback;

  if (typeof source === 'object') {
    // Username takes precedence (authoritative identity)
    if (source.username && DM_IDENTITY[source.username]) {
      return DM_IDENTITY[source.username].displayName;
    }
    // User ID fallback (for approved_by, dm_user_id, user_id fields)
    const uid = source.approved_by ?? source.dm_user_id ?? source.user_id;
    if (uid !== undefined && uid !== null) {
      const viaId = USER_ID_MAP[String(uid)];
      if (viaId) return DM_IDENTITY[viaId].displayName;
    }
    // Legacy DB name (from API/DB) mapped at presentation only
    const mapped = source.name ? LEGACY_NAME_MAP[source.name] : undefined;
    if (mapped) return mapped;
    return source.name?.trim() || fallback;
  }

  // String input: could be a username or a legacy DB name
  if (DM_IDENTITY[source]) return DM_IDENTITY[source].displayName;
  if (LEGACY_NAME_MAP[source]) return LEGACY_NAME_MAP[source];
  return source.trim() || fallback;
};

export const getDmPositionLabel = (source: DmSource, fallback = 'Anggota Panel'): string => {
  if (!source) return fallback;
  if (typeof source === 'object') {
    if (source.username && DM_IDENTITY[source.username]) return DM_IDENTITY[source.username].position;
    const uid = source.user_id ?? source.dm_user_id ?? source.approved_by;
    if (uid !== undefined && uid !== null) {
      const viaId = USER_ID_MAP[String(uid)];
      if (viaId) return DM_IDENTITY[viaId].position;
    }
    return fallback;
  }
  if (DM_IDENTITY[source]) return DM_IDENTITY[source].position;
  return fallback;
};
