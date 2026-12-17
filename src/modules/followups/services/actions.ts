'use server';
import 'server-only';
import { ADMIN_ONLY, guarded } from '@/modules/auth';
import type { FollowUpForm } from '../types';
import { deleteFollowUp, saveFollowUp, setFollowUpActive } from './rules';

/** Returns Meta's review so the toast can say whether it's sending yet. */
export async function saveFollowUpAction(id: string | null, age: string, input: FollowUpForm) {
  return guarded(ADMIN_ONLY, async () => (await saveFollowUp(id, age, input)).review);
}

export async function setFollowUpActiveAction(id: string, isActive: boolean) {
  return guarded(ADMIN_ONLY, () => setFollowUpActive(id, isActive));
}

export async function deleteFollowUpAction(id: string) {
  return guarded(ADMIN_ONLY, () => deleteFollowUp(id));
}
