'use server';
import 'server-only';
import { z } from 'zod';
import { ADMIN_ONLY, guarded } from '@/modules/auth';
import { dailyFilterSchema, type DailyFilterInput, type DailyMessageInput } from '../types';
import {
  deleteDailyMessage,
  moveDailyMessage,
  saveDailyMessage,
  uploadDailyImage,
} from './messages';
import { countMatches } from './queries';

const id = z.uuid();

export async function saveDailyMessageAction(messageId: string | null, input: DailyMessageInput) {
  return guarded(ADMIN_ONLY, async () => {
    await saveDailyMessage(messageId && id.parse(messageId), input);
    return null;
  });
}

export async function moveDailyMessageAction(messageId: string, day: number) {
  return guarded(ADMIN_ONLY, async () => {
    await moveDailyMessage(id.parse(messageId), day);
    return null;
  });
}

export async function deleteDailyMessageAction(messageId: string) {
  return guarded(ADMIN_ONLY, async () => {
    await deleteDailyMessage(id.parse(messageId));
    return null;
  });
}

/** Returns the image's public link. */
export async function uploadDailyImageAction(form: FormData) {
  return guarded(ADMIN_ONLY, () => uploadDailyImage(form), { refresh: false });
}

/** "Matches N leads right now" under the filter. */
export async function countMatchesAction(filter: DailyFilterInput) {
  return guarded(ADMIN_ONLY, () => countMatches(dailyFilterSchema.parse(filter)), {
    refresh: false,
  });
}
