import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { realtimePublicConfig } from '@/lib/realtime/client';
import { paymentLinksAreFake } from '@/lib/config';
import { CAN_ACT, requireUser } from '@/modules/auth';
import { listQuestions } from '@/modules/bot';
import {
  Button,
  DateTime,
  KeyValueList,
  Money,
  PageHeader,
  Phone,
  SectionCard,
  StatusBadge,
} from '@/modules/core/components';
import {
  AssignBatchDialog,
  currentOffer,
  EnrollmentActions,
  listOpenBatches,
  OfferSeatDialog,
} from '@/modules/enrollments';
import {
  DeliveryToggle,
  getLeadDetail,
  LeadStatusControl,
  LeadTimeline,
  leadName,
  NotesForm,
  ResolveButton,
  SOURCE_LABEL,
} from '@/modules/leads';
import { ChatThread, isWindowOpen, listMessages } from '@/modules/messaging';
import {
  listPayableEnrollments,
  ManualPaymentDialog,
  METHOD_LABEL,
  requestPaymentAction,
} from '@/modules/payments';
import { userNames } from '@/modules/settings';
import { recordManualPaymentAndRunJobs } from '../../../_jobs/actions';
import { templateOptions } from './templateOptions';

// Server actions run under this page's limit, including the Meta call a send makes in after().
export const maxDuration = 60;

const UUID = /^[0-9a-f-]{36}$/i;
const ANSWER_LABEL: Record<string, string> = {
  name: 'Name',
  age: 'Age',
  course: 'Course',
  batch: 'Batch',
  confirm: 'Confirmed',
};

export default async function LeadPage({ params }: PageProps<'/leads/[id]'>) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const user = await requireUser();
  const lead = await getLeadDetail(id);
  if (!lead) notFound();

  const canAct = CAN_ACT.includes(user.role);
  const [chat, windowOpen, staff, openBatches, payable, seatOffer, questions] = await Promise.all([
    listMessages(id),
    isWindowOpen(lead),
    userNames(),
    canAct ? listOpenBatches() : [],
    canAct ? listPayableEnrollments() : [],
    currentOffer(id),
    listQuestions(),
  ]);
  // Custom questions are named by staff ("Goal"); built-in ones by ANSWER_LABEL.
  const answerLabel = (key: string) =>
    ANSWER_LABEL[key] ?? questions.find((q) => q.key === key)?.title ?? 'Removed question';
  const name = leadName(lead);
  const { messages } = chat;
  const lastIn = messages.findLast((m) => m.direction === 'IN');
  const unread = lastIn && lastIn === messages.at(-1) && lastIn.status !== 'READ';
  const canAssignBatch = ['ASKING', 'QUALIFIED', 'WAITLISTED'].includes(lead.status);
  const payableHere = payable.filter((p) => lead.enrollments.some((e) => e.id === p.id));

  return (
    <>
      <PageHeader
        title={name}
        description={
          lead.profileName && lead.profileName !== name
            ? `WhatsApp name: ${lead.profileName}`
            : undefined
        }
        backHref="/leads"
        actions={
          canAct && (
            <>
              {(lead.needsHuman || unread) && <ResolveButton leadId={lead.id} />}
              {lead.status === 'WAITLISTED' && (
                <OfferSeatDialog
                  leadId={lead.id}
                  leadName={name}
                  courseId={lead.courseId}
                  batches={openBatches}
                />
              )}
              {canAssignBatch && (
                <AssignBatchDialog
                  leadId={lead.id}
                  leadName={name}
                  courseId={lead.courseId}
                  batches={openBatches}
                />
              )}
            </>
          )
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <SectionCard title="WhatsApp">
            <ChatThread
              key={lead.id}
              leadId={lead.id}
              initial={chat}
              canAct={canAct}
              windowOpen={windowOpen}
              optedOut={!!lead.optedOutAt}
              templates={canAct ? templateOptions(lead) : []}
              realtime={realtimePublicConfig()}
            />
          </SectionCard>
          <SectionCard title="Status history">
            <LeadTimeline events={lead.events} staff={staff} />
          </SectionCard>
        </div>

        <div className="flex flex-col gap-6">
          <SectionCard title="Profile">
            <div className="flex flex-col gap-4">
              <KeyValueList
                items={[
                  {
                    label: 'Status',
                    value: (
                      <span className="flex flex-wrap gap-1">
                        <StatusBadge status={lead.status} />
                        {lead.needsHuman && <StatusBadge status="NEEDS_HUMAN" />}
                      </span>
                    ),
                  },
                  { label: 'Phone', value: <Phone e164={lead.phoneE164} /> },
                  {
                    label: 'Source',
                    value: lead.adName
                      ? `${SOURCE_LABEL[lead.source]} · ${lead.adName}`
                      : SOURCE_LABEL[lead.source],
                  },
                  { label: 'Course', value: lead.course?.name ?? '—' },
                  ...(seatOffer
                    ? [
                        {
                          label: 'Seat offer',
                          value: (
                            <span>
                              {seatOffer.batch.name}, until <DateTime value={seatOffer.expiresAt} />
                            </span>
                          ),
                        },
                      ]
                    : []),
                  { label: 'Assigned to', value: lead.assignedTo?.name ?? '—' },
                  { label: 'First message', value: <DateTime value={lead.createdAt} /> },
                  {
                    label: 'Last message',
                    value: lead.lastInboundAt ? <DateTime value={lead.lastInboundAt} /> : '—',
                  },
                ]}
              />
              {canAct && (
                <LeadStatusControl leadId={lead.id} leadName={name} status={lead.status} />
              )}
            </div>
          </SectionCard>

          <SectionCard title="Answers">
            {lead.answers.length ? (
              <KeyValueList
                items={lead.answers.map((a) => ({
                  label: answerLabel(a.questionKey),
                  value: a.answerLabel,
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">No answers yet.</p>
            )}
          </SectionCard>

          {lead.enrollments.map((e) => (
            <SectionCard
              key={e.id}
              title="Enrollment"
              description={`${e.batch.course.name} · ${e.batch.name}`}
              actions={
                canAct && (
                  <EnrollmentActions
                    enrollment={{
                      id: e.id,
                      status: e.status,
                      leadName: name,
                      batch: { id: e.batch.id, name: e.batch.name, courseId: e.batch.courseId },
                    }}
                    batches={openBatches}
                    requestPayment={paymentLinksAreFake() ? undefined : requestPaymentAction}
                  />
                )
              }
            >
              <KeyValueList
                items={[
                  { label: 'Status', value: <StatusBadge status={e.status} /> },
                  {
                    label: 'Trial',
                    value: (
                      <span>
                        <DateTime value={e.trialStart} dateOnly /> –{' '}
                        <DateTime value={e.trialEnd} dateOnly />
                      </span>
                    ),
                  },
                  {
                    label: 'Zoom link',
                    value: e.zoomJoinUrl ? (
                      <Button variant="link" className="h-auto p-0" asChild>
                        <a href={e.zoomJoinUrl} target="_blank" rel="noreferrer">
                          Open link <ExternalLink className="size-4" aria-hidden />
                        </a>
                      </Button>
                    ) : (
                      'Not sent yet'
                    ),
                  },
                  {
                    label: 'Link sent',
                    value: e.linkSentAt ? <DateTime value={e.linkSentAt} /> : '—',
                  },
                  { label: 'Paid', value: e.paidAt ? <DateTime value={e.paidAt} /> : '—' },
                  ...(e.cancelReason
                    ? [{ label: 'Cancelled because', value: e.cancelReason }]
                    : []),
                ]}
              />
            </SectionCard>
          ))}

          <SectionCard
            title="Payments"
            actions={
              canAct &&
              payableHere.length > 0 && (
                <ManualPaymentDialog
                  enrollments={payableHere}
                  enrollmentId={payableHere[0].id}
                  recordPayment={recordManualPaymentAndRunJobs}
                />
              )
            }
          >
            {lead.enrollments.some((e) => e.payments.length) ? (
              <ul className="flex flex-col gap-3">
                {lead.enrollments.flatMap((e) =>
                  e.payments.map((p) => (
                    <li key={p.id} className="flex flex-col gap-1 text-sm">
                      <span className="flex flex-wrap items-center gap-2">
                        <Money paise={p.amountPaise} />
                        <StatusBadge status={p.status} />
                        <span className="text-muted-foreground">{METHOD_LABEL[p.method]}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        <DateTime value={p.paidAt ?? p.createdAt} />
                        {p.razorpayPaymentId && ` · ${p.razorpayPaymentId}`}
                      </span>
                    </li>
                  )),
                )}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No payments yet.</p>
            )}
          </SectionCard>

          <SectionCard title="Delivery and notes">
            <div className="flex flex-col gap-4">
              <DeliveryToggle leadId={lead.id} delivered={!!lead.deliveredAt} canEdit={canAct} />
              <NotesForm leadId={lead.id} notes={lead.notes} canEdit={canAct} />
            </div>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
