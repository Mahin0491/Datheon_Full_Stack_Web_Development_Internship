import { parseValidUuid } from '../utils.js';

/**
 * Customer Account profile & notifications service.
 * Never attempts to mutate privileged profile columns (`role`, `is_active`).
 */

export function validateProfileUpdateInput(input) {
  const fullName = String(input?.fullName || '').trim();
  const phone = String(input?.phone || '').trim();

  if (fullName.length < 2 || fullName.length > 120) {
    return { valid: false, error: 'Full name must be between 2 and 120 characters.' };
  }
  if (phone.length > 0 && (phone.length < 6 || phone.length > 30)) {
    return { valid: false, error: 'Contact phone number must be 6–30 characters or left blank.' };
  }
  return {
    valid: true,
    error: '',
    value: {
      full_name: fullName,
      phone: phone || null,
    },
  };
}

export async function updateCustomerProfile({ client, userId, fullName, phone = '' }) {
  const validUserId = parseValidUuid(userId);
  if (!client || !validUserId) {
    throw new Error('Authenticated customer session is required.');
  }

  const checked = validateProfileUpdateInput({ fullName, phone });
  if (!checked.valid) {
    throw new Error(checked.error);
  }

  const { data, error } = await client
    .from('profiles')
    .update(checked.value)
    .eq('id', validUserId)
    .select('id, email, full_name, phone, role, is_active, created_at')
    .single();

  if (error) {
    throw new Error(error.message || 'Unable to update your profile.');
  }
  return data;
}

export async function fetchCustomerNotifications({ client, userId, limit = 15 }) {
  const validUserId = parseValidUuid(userId);
  if (!client || !validUserId) {
    return [];
  }

  const { data, error } = await client
    .from('notifications')
    .select('id, order_id, type, title, message, link_path, is_read, created_at')
    .eq('user_id', validUserId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message || 'Unable to load notifications.');
  }
  return data || [];
}

export async function markNotificationRead({ client, userId, notificationId }) {
  const validUserId = parseValidUuid(userId);
  const validNotifId = parseValidUuid(notificationId);
  if (!client || !validUserId || !validNotifId) {
    return;
  }

  await client
    .from('notifications')
    .update({ is_read: true })
    .eq('id', validNotifId)
    .eq('user_id', validUserId);
}
