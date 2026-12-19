'use client';

import { useState, useTransition } from 'react';
import { SortableList, toast } from '@/modules/core/components';
import { reorderQuestionsAction } from '../services/actions';
import type { OptionsPreview, ScriptQuestion } from '../services/script';
import { questionName, QuestionEditor } from './QuestionEditor';

/** Name opens the script and batch books the trial (confirm follows it): they stay put. */
const PINNED = ['name', 'batch', 'confirm'];

/**
 * The bot's questions in order. Drag (or Move up / down) the ones between name and batch; each
 * move saves straight away. Render with `key` = the question ids, so adding or deleting resets it.
 */
export function QuestionList({
  questions,
  previews,
}: {
  questions: ScriptQuestion[];
  previews: Partial<Record<string, OptionsPreview>>;
}) {
  const [order, setOrder] = useState(questions);
  const [pending, startTransition] = useTransition();

  function save(next: ScriptQuestion[]) {
    const before = order;
    setOrder(next);
    startTransition(async () => {
      const res = await reorderQuestionsAction(next.map((q) => q.id));
      if (res.ok) return void toast.success('Question order saved');
      setOrder(before);
      toast.error(res.error);
    });
  }

  return (
    <SortableList
      items={order}
      getId={(q) => q.id}
      getLabel={questionName}
      isLocked={(q) => PINNED.includes(q.key)}
      disabled={pending}
      onReorder={save}
      renderItem={(q) => <QuestionEditor question={q} preview={previews[q.key]} />}
    />
  );
}
