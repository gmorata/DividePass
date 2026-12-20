import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { attachGroupOwners, fetchPublicProfilesById } from '../lib/publicProfiles';
import { useAuth } from './useAuth';

// Etapa 1: colunas explicitas e seguras de groups (sem pix_key, pix_type,
// owner_contact, reference_code, rejection_reason, reviewed_by). O dono e
// resolvido via public_profiles (attachGroupOwners), sem e-mail.
// Etapa 2 (hotfix): embed de credencial REMOVIDO da carga de grupos
// open/forming (pre-compra). O embed em SUBSCRIPTION_SELECT fica por ora:
// e a fonte pos-compra da tela de credenciais ate a Edge reveal-credentials.
const GROUP_COLUMNS = `id, service_id, owner_id, name, slug, description, rules, tags,
  status, price_per_slot, billing_cycle, available_cycles, custom_cycle_months,
  custom_cycle_label, max_size, has_slot_limit, has_entrance_fee, entrance_fee,
  verified, is_official, created_at`;
const SUBSCRIPTION_GROUP_COLUMNS = `id, service_id, owner_id, name, slug, rules, status,
  price_per_slot, custom_cycle_months, custom_cycle_label, is_official,
  email_code_enabled, email_code_method`;
const GROUP_SELECT = `
  ${GROUP_COLUMNS},
  service:service_id (*),
  members:group_members (id, user_id, status)
`;
const SUBSCRIPTION_SELECT = `
  *,
  group:group_id (${SUBSCRIPTION_GROUP_COLUMNS},
    credential:group_credentials (*), profiles:group_profiles (*)),
  service:service_id (*)
`;

async function attachOwners(groups, subscriptions) {
  const [groupsWithOwners, ownerProfiles] = await Promise.all([
    attachGroupOwners(groups || []),
    fetchPublicProfilesById((subscriptions || []).map((sub) => sub.group?.owner_id)),
  ]);
  const subscriptionsWithOwners = (subscriptions || []).map((sub) =>
    sub.group
      ? { ...sub, group: { ...sub.group, owner: ownerProfiles[sub.group.owner_id] || null } }
      : sub
  );
  return [groupsWithOwners, subscriptionsWithOwners];
}

const getActiveMembers = (group) =>
  group.members?.filter(m => m.status === 'active').length || 0;

const getMaxSize = (group, service) =>
  service?.max_group_size || group.max_size;

const getAvailableSpots = (group, service) => {
  const maxSize = getMaxSize(group, service);
  return Math.max(0, maxSize - getActiveMembers(group));
};

const isGroupFull = (group, service) =>
  getAvailableSpots(group, service) === 0;

export function useAppData() {
  const { user } = useAuth();
  const [streamingServices, setStreamingServices] = useState([]);
  const [groups, setGroups] = useState([]);
  const [activeSubscriptions, setActiveSubscriptions] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const currentUser = useMemo(() => {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.user_metadata?.name || user.email
    };
  }, [user]);

  const fetchData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [servicesRes, groupsRes, subscriptionsRes] = await Promise.all([
        supabase.from('streaming_services').select('*').eq('status', 'active').order('name'),
        supabase.from('groups').select(GROUP_SELECT).in('status', ['open', 'forming']),
        supabase.from('user_subscriptions').select(SUBSCRIPTION_SELECT)
          .eq('user_id', user.id).eq('status', 'active')
      ]);

      if (servicesRes.error) throw servicesRes.error;
      if (groupsRes.error) throw groupsRes.error;
      if (subscriptionsRes.error) throw subscriptionsRes.error;

      const [groupsWithOwners, subscriptionsWithOwners] = await attachOwners(
        groupsRes.data, subscriptionsRes.data
      );
      setStreamingServices(servicesRes.data || []);
      setGroups(groupsWithOwners);
      setActiveSubscriptions(subscriptionsWithOwners);
    } catch (err) {
      console.error('Error fetching app data:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!user) {
        if (!cancelled) setLoading(false);
        return;
      }

      if (!cancelled) setLoading(true);

      try {
        const [servicesRes, groupsRes, subscriptionsRes, announcementsRes] = await Promise.all([
          supabase.from('streaming_services').select('*').eq('status', 'active').order('name'),
          supabase.from('groups').select(GROUP_SELECT).in('status', ['open', 'forming']),
          supabase.from('user_subscriptions').select(SUBSCRIPTION_SELECT)
            .eq('user_id', user.id).eq('status', 'active'),
          supabase.from('announcements').select('*').eq('is_active', true).or(`target_user_id.is.null,target_user_id.eq.${user.id}`).order('created_at', { ascending: false })
        ]);

        if (servicesRes.error) throw servicesRes.error;
        if (groupsRes.error) throw groupsRes.error;
        if (subscriptionsRes.error) throw subscriptionsRes.error;

        const [groupsWithOwners, subscriptionsWithOwners] = await attachOwners(
          groupsRes.data, subscriptionsRes.data
        );

        if (!cancelled) {
          setStreamingServices(servicesRes.data || []);
          setGroups(groupsWithOwners);
          setActiveSubscriptions(subscriptionsWithOwners);
          setAnnouncements(announcementsRes.data || []);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && user) {
        load();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user]);

  const getServiceById = useCallback((id) => {
    return streamingServices.find(s => s.id === id);
  }, [streamingServices]);

  const getActiveServices = useCallback(() => {
    return activeSubscriptions.map(sub => ({
      ...sub,
      service: sub.service,
      group: {
        ...sub.group,
        credentials: sub.group?.credential || [],
        profiles: sub.group?.profiles || [],
        owner: sub.group?.owner || null
      }
    }));
  }, [activeSubscriptions]);

  const getAvailableServices = useCallback(() => {
    return streamingServices.map(service => {
      const serviceGroups = groups.filter(g => g.service_id === service.id);
      return {
        ...service,
        groups: serviceGroups,
        availableGroups: serviceGroups.filter(g =>
          !isGroupFull(g, service) && !g.members?.some(m => m.user_id === user?.id && m.status === 'active')
        )
      };
    });
  }, [streamingServices, groups, user?.id]);

  const getServiceGroups = useCallback((serviceIdOrSlug) => {
    const service = streamingServices.find(s => s.id === serviceIdOrSlug || s.slug === serviceIdOrSlug);
    const serviceGroups = groups.filter(g => g.service_id === service?.id);
    return { service, groups: serviceGroups };
  }, [streamingServices, groups]);

  const getGroupDetails = useCallback((groupId) => {
    const group = groups.find(g => g.id === groupId);
    if (!group) return null;
    const service = getServiceById(group.service_id);
    return {
      group: {
        ...group,
        credentials: []
      },
      service,
      spots: getAvailableSpots(group, service)
    };
  }, [groups, getServiceById]);

  const getGroupBySlug = useCallback((slug) => {
    const group = groups.find(g => g.slug === slug || g.id === slug);
    if (!group) return null;
    const service = getServiceById(group.service_id);
    return {
      group: {
        ...group,
        credentials: []
      },
      service,
      spots: getAvailableSpots(group, service)
    };
  }, [groups, getServiceById]);

  const isSubscribedToService = useCallback((serviceIdOrSlug) => {
    const service = streamingServices.find(s => s.id === serviceIdOrSlug || s.slug === serviceIdOrSlug);
    return activeSubscriptions.some(sub => sub.service_id === service?.id);
  }, [activeSubscriptions, streamingServices]);

  const getUserSubscriptionForService = useCallback((serviceIdOrSlug) => {
    const service = streamingServices.find(s => s.id === serviceIdOrSlug || s.slug === serviceIdOrSlug);
    return activeSubscriptions.find(sub => sub.service_id === service?.id);
  }, [activeSubscriptions, streamingServices]);

  const joinGroup = useCallback(async (groupId) => {
    if (!user) return { error: 'Usuário não autenticado' };

    try {
      const { data: groupData, error: groupError } = await supabase
        .from('groups')
        .select(`
          id, service_id, max_size,
          service:service_id (max_group_size),
          members:group_members (id, user_id, status)
        `)
        .eq('id', groupId)
        .single();

      if (groupError) throw groupError;

      const maxSize = groupData.service?.max_group_size || groupData.max_size;
      const activeMembers = groupData.members?.filter(m => m.status === 'active').length || 0;

      if (activeMembers >= maxSize) {
        throw new Error('Grupo está cheio');
      }

      const alreadySubscribed = activeSubscriptions.some(
        sub => sub.service_id === groupData.service_id
      );

      const { error: memberError } = await supabase
        .from('group_members')
        .insert({
          group_id: groupId,
          user_id: user.id,
          profile_name: 'Membro',
          status: 'active'
        });

      if (memberError) throw memberError;

      if (!alreadySubscribed) {
        const { error: subError } = await supabase
          .from('user_subscriptions')
          .insert({
            user_id: user.id,
            group_id: groupId,
            service_id: groupData.service_id,
            status: 'active',
            started_at: new Date().toISOString().split('T')[0],
            expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
          });

        if (subError) throw subError;
      }

      await fetchData();
      return { error: null };
    } catch (err) {
      console.error('Error joining group:', err);
      return { error: err.message };
    }
  }, [user, activeSubscriptions, fetchData]);

  const getUnviewedAnnouncements = useCallback(() => {
    if (!user) return [];
    try {
      const dismissed = JSON.parse(localStorage.getItem('dismissed_announcements') || '[]');
      return announcements.filter(a => !dismissed.includes(a.id));
    } catch {
      return announcements;
    }
  }, [announcements, user]);

  const dismissAnnouncement = useCallback(async (announcementId) => {
    if (!user) return;
    const dismissed = JSON.parse(localStorage.getItem('dismissed_announcements') || '[]');
    if (!dismissed.includes(announcementId)) {
      dismissed.push(announcementId);
      localStorage.setItem('dismissed_announcements', JSON.stringify(dismissed));
    }
    await supabase.from('user_announcement_views').upsert(
      { announcement_id: announcementId, user_id: user.id },
      { onConflict: 'announcement_id,user_id' }
    );
  }, [user]);

  return {
    streamingServices,
    groups,
    activeSubscriptions,
    announcements,
    currentUser,
    loading,
    error,
    getActiveServices,
    getAvailableServices,
    getServiceGroups,
    getGroupDetails,
    getGroupBySlug,
    isSubscribedToService,
    getUserSubscriptionForService,
    joinGroup,
    getUnviewedAnnouncements,
    dismissAnnouncement,
    refresh: fetchData
  };
}
