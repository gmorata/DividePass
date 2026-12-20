import { supabase } from './supabase';

// Etapa 1 (contencao P0): perfis de terceiros vem da view public.public_profiles
// (id, name, nickname, avatar_url, role), nunca de public.users, cuja RLS passa a
// permitir apenas o proprio perfil (+ admin). Sem e-mail/telefone de terceiros.
export const PUBLIC_PROFILE_COLUMNS = 'id, name, nickname, avatar_url, role';

export async function fetchPublicProfilesById(ids) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))];
  if (uniqueIds.length === 0) return {};

  const { data, error } = await supabase
    .from('public_profiles')
    .select(PUBLIC_PROFILE_COLUMNS)
    .in('id', uniqueIds);

  if (error) {
    console.error('Error fetching public profiles:', error);
    return {};
  }

  return Object.fromEntries((data || []).map((profile) => [profile.id, profile]));
}

// Anexa o perfil publico em item[targetKey] a partir de item[idKey],
// mantendo o shape que a UI ja consome (ex.: group.owner, member.user).
export async function attachPublicProfiles(items, idKey, targetKey) {
  if (!items?.length) return items || [];
  const profilesById = await fetchPublicProfilesById(items.map((item) => item?.[idKey]));
  return items.map((item) => ({
    ...item,
    [targetKey]: profilesById[item?.[idKey]] || null,
  }));
}

export const attachGroupOwners = (groups) =>
  attachPublicProfiles(groups, 'owner_id', 'owner');

export async function fetchAdminPublicProfile() {
  const { data, error } = await supabase
    .from('public_profiles')
    .select(PUBLIC_PROFILE_COLUMNS)
    .eq('role', 'admin')
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Error fetching admin public profile:', error);
    return null;
  }
  return data || null;
}
