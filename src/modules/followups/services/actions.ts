'use server';
import 'server-only';
import { ADMIN_ONLY, guarded } from '@/modules/auth';
import type { FollowUpForm } from '../types';
import { worstReview } from '../utils';
import { deleteFollowUp, saveFollowUp, setFollowUpActive } from './rules';

/** Returns the worst of Meta's reviews so the toast can say whether it's all sending yet. */
export async function saveFollowUpAction(id: string | null, age: string, input: FollowUpForm) {
  return guarded(ADMIN_ONLY, async () =>
    worstReview((await saveFollowUp(id, age, input)).messages),
  );
}

export async function setFollowUpActiveAction(id: string, isActive: boolean) {
  return guarded(ADMIN_ONLY, () => setFollowUpActive(id, isActive));
}

export async function deleteFollowUpAction(id: string) {
  return guarded(ADMIN_ONLY, () => deleteFollowUp(id));
}
