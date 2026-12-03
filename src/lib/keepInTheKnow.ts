import { getApiBaseUrl } from '../services/api-client';
import { adminFetch } from './adminAuth';
import { apiAuthFetch } from './sessionAuth';

export type KeepInTheKnowStatus = {
  enabled: boolean;
  campaignId: string;
  shouldShow: boolean;
  confirmed: boolean;
  reason?: string;
};

export async function fetchKeepInTheKnowStatus(): Promise<KeepInTheKnowStatus> {
  const res = await apiAuthFetch(`${getApiBaseUrl()}/api/keep-in-the-know/status`);
  if (!res) {
    return {
      enabled: false,
      campaignId: 'schedule-views-v1',
      shouldShow: false,
      confirmed: false,
      reason: 'no_session',
    };
  }
  const data = (await res.json().catch(() => ({}))) as Partial<KeepInTheKnowStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to load Keep in the Know status (${res.status})`);
  }
  return {
    enabled: data.enabled === true,
    campaignId: String(data.campaignId || 'schedule-views-v1'),
    shouldShow: data.shouldShow === true,
    confirmed: data.confirmed === true,
    reason: data.reason,
  };
}

export async function confirmKeepInTheKnow(campaignId: string): Promise<void> {
  const res = await apiAuthFetch(`${getApiBaseUrl()}/api/keep-in-the-know/confirm`, {
    method: 'POST',
    body: JSON.stringify({ campaignId }),
  });
  if (!res) throw new Error('Sign in required to confirm Keep in the Know');
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Failed to confirm Keep in the Know (${res.status})`);
  }
}

export type KeepInTheKnowAdminStats = {
  enabled: boolean;
  campaignId: string;
  confirmedCount: number;
};

export async function fetchKeepInTheKnowAdminStats(): Promise<KeepInTheKnowAdminStats> {
  const res = await adminFetch('/api/admin/keep-in-the-know/stats');
  const data = (await res.json().catch(() => ({}))) as Partial<KeepInTheKnowAdminStats> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to load Keep in the Know stats (${res.status})`);
  }
  return {
    enabled: data.enabled === true,
    campaignId: String(data.campaignId || 'schedule-views-v1'),
    confirmedCount: Number(data.confirmedCount) || 0,
  };
}
