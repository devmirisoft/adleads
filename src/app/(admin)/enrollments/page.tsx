import { paymentLinksAreFake } from '@/lib/config';
import { CAN_ACT, requireUser } from '@/modules/auth';
import { listAllBatches } from '@/modules/batches';
import { ExportButton, PageHeader } from '@/modules/core/components';
import { flatParams } from '@/modules/core/utils';
import {
  EnrollmentFilterBar,
  enrollmentFiltersSchema,
  EnrollmentTable,
  listEnrollments,
  listOpenBatches,
  todayIst,
} from '@/modules/enrollments';
import { requestPaymentAction } from '@/modules/payments';

export default async function EnrollmentsPage({ searchParams }: PageProps<'/enrollments'>) {
  const user = await requireUser();
  const canAct = CAN_ACT.includes(user.role);
  const filters = enrollmentFiltersSchema.parse(flatParams(await searchParams));
  const [result, allBatches, openBatches, today] = await Promise.all([
    listEnrollments(filters),
    listAllBatches(),
    listOpenBatches(),
    todayIst(),
  ]);

  return (
    <>
      <PageHeader
        title="Enrollments"
        description="Trials and paid students, by batch"
        actions={canAct && <ExportButton href="/api/admin/export/enrollments" />}
      />
      <EnrollmentFilterBar batches={allBatches} />
      <EnrollmentTable
        data={result.items}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        today={today}
        batches={openBatches}
        canAct={canAct}
        requestPayment={paymentLinksAreFake() ? undefined : requestPaymentAction}
      />
    </>
  );
}
