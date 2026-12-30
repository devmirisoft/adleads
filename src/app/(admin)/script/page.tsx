import { storageEnabled } from '@/lib/config';
import { requireRole } from '@/modules/auth';
import { CoursesTable, listAllBatches, listCourses } from '@/modules/batches';
import { AddQuestionDialog, listQuestions, QuestionList, scriptPreview } from '@/modules/bot';
import { PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@/modules/core/components';
import { DailyMessagesBoard, listDailyMessages } from '@/modules/daily';
import { LEAD_STAGE_KEYS, LEAD_STAGES } from '@/modules/leads';
import { listApprovedTemplates } from '@/modules/messaging';
import { BotMessageEditor, getBotMessages, type BotMessageKey } from '@/modules/settings';

/** Replies that aren't part of the normal booking flow. */
const OTHER_REPLIES: BotMessageKey[] = [
  'msg_link_changed',
  'msg_no_seats',
  'msg_waitlist',
  'msg_link_coming',
  'msg_trial_used',
  'msg_handed_over',
  'msg_stuck',
];

/** Meta down or the token lacking access: the board says so and still shows saved messages. */
const templatesOrNull = () =>
  listApprovedTemplates().catch((e: unknown) => {
    console.error('[script] template list failed', e);
    return null;
  });

export default async function ScriptPage() {
  await requireRole('ADMIN');
  const [questions, courses, batches, messages, preview, daily, templates] = await Promise.all([
    listQuestions(),
    listCourses(),
    listAllBatches(),
    getBotMessages(),
    scriptPreview(),
    listDailyMessages(),
    templatesOrNull(),
  ]);
  const message = (key: BotMessageKey) => (
    <BotMessageEditor key={key} messageKey={key} text={messages[key]} />
  );
  const choices = {
    stages: LEAD_STAGE_KEYS.map((s) => ({ value: s, label: LEAD_STAGES[s].label })),
    courses: courses.map((c) => ({ id: c.id, name: c.name })),
    batches: batches.map((b) => ({ id: b.id, name: `${b.course.name} · ${b.name}` })),
    answers: questions
      .filter((q) => q.key.startsWith('custom_') && q.inputType === 'BUTTONS')
      .map((q) => ({
        questionKey: q.key,
        title: q.title ?? 'Question',
        options: q.options.map((o) => ({ value: o.value, label: o.label })),
      })),
  };

  return (
    <>
      <PageHeader
        title="Bot script"
        description="Everything the WhatsApp bot says, in the order a lead sees it"
      />
      <Tabs defaultValue="conversation">
        <TabsList>
          <TabsTrigger value="conversation">Conversation</TabsTrigger>
          <TabsTrigger value="daily">Daily messages</TabsTrigger>
          <TabsTrigger value="other">Other replies</TabsTrigger>
          <TabsTrigger value="courses">Courses</TabsTrigger>
        </TabsList>
        <TabsContent value="conversation" className="mt-4 flex flex-col gap-6">
          <div className="flex justify-end">
            <AddQuestionDialog />
          </div>
          {message('welcome_text')}
          <QuestionList
            key={questions.map((q) => `${q.id}:${q.step}`).join()}
            questions={questions}
            previews={preview}
          />
          {message('msg_trial_link')}
          {message('msg_invite')}
          {message('msg_paid_link')}
        </TabsContent>
        <TabsContent value="daily" className="mt-4">
          <DailyMessagesBoard
            messages={daily}
            templates={templates}
            choices={choices}
            canUpload={storageEnabled()}
          />
        </TabsContent>
        <TabsContent value="other" className="mt-4 flex flex-col gap-6">
          {OTHER_REPLIES.map(message)}
        </TabsContent>
        <TabsContent value="courses" className="mt-4">
          <CoursesTable courses={courses} templates={templates} />
        </TabsContent>
      </Tabs>
    </>
  );
}
