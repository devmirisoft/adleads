'use server';
import 'server-only';
import { z } from 'zod';
import { ADMIN_ONLY, guarded } from '@/modules/auth';
import type { NewQuestion, QuestionUpdate } from '../types';
import { addQuestion, deleteQuestion, reorderQuestions, updateQuestion } from './script';

export async function saveQuestionAction(questionId: string, input: QuestionUpdate) {
  return guarded(ADMIN_ONLY, async () => {
    await updateQuestion(z.uuid().parse(questionId), input);
    return null;
  });
}

export async function addQuestionAction(input: NewQuestion) {
  return guarded(ADMIN_ONLY, async () => {
    await addQuestion(input);
    return null;
  });
}

export async function deleteQuestionAction(questionId: string) {
  return guarded(ADMIN_ONLY, async () => {
    await deleteQuestion(z.uuid().parse(questionId));
    return null;
  });
}

export async function reorderQuestionsAction(ids: string[]) {
  return guarded(ADMIN_ONLY, async () => {
    await reorderQuestions(z.array(z.uuid()).max(50).parse(ids));
    return null;
  });
}
