import { paymentLinksAreFake } from '@/lib/config';
import { ADMIN_ONLY, CAN_ACT, requireUser } from '@/modules/auth';
import { listAllBatches, listCourses } from '@/modules/batches';
import { ExportButton, PageHeader } from '@/modules/core/components';
import { flatParams } from '@/modules/core/utils';
import { FollowUpsCard, listFollowUps, sendsRightAway } from '@/modules/followups';
import {
  AGE_LABEL,
  ImportLeadsDialog,
  LEAD_STAGE_KEYS,
  LEAD_STAGES,
  LeadFilterBar,
  leadFiltersSchema,
  LeadsTable,
  listLeads,
} from '@/modules/leads';
import { listStaff } from '@/modules/settings';
import { sendPaymentLinks } from '../../_jobs/actions';

const STAGE_OPTIONS = LEAD_STAGE_KEYS.map((s) => ({ value: s, label: LEAD_STAGES[s].label }));

export default async function LeadsPage({ searchParams }: PageProps<'/leads'>) {
  const user = await requireUser();
  const canAct = CAN_ACT.includes(user.role);
  const filters = leadFiltersSchema.parse(flatParams(await searchParams));
  const [result, courses, batches, staff, followUps] = await Promise.all([
    listLeads(filters),
    listCourses(),
    listAllBatches(),
    listStaff(),
    filters.age ? listFollowUps(filters.age) : [],
  ]);

  return (
    <>
      <PageHeader
        title="Leads"
        description="Everyone who messaged us on WhatsApp, plus imported leads"
        actions={
          canAct && (
            <>
              <ImportLeadsDialog />
              <ExportButton href="/api/admin/export/leads" />
            </>
          )
        }
      />
      <LeadFilterBar courses={courses} batches={batches} />
      {filters.age && (
        <FollowUpsCard
          age={filters.age}
          ageLabel={AGE_LABEL[filters.age]}
          rightAway={sendsRightAway(filters.age)}
          stages={STAGE_OPTIONS}
          followUps={followUps}
          canEdit={ADMIN_ONLY.includes(user.role)}
        />
      )}
      <LeadsTable
        data={result.items}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        staff={staff}
        canAct={canAct}
        currentUserId={user.id}
        sendPaymentLinks={paymentLinksAreFake() ? undefined : sendPaymentLinks}
      />
    </>
  );
}
