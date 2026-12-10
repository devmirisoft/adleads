import { ADMIN_ONLY, CAN_ACT, requireUser } from '@/modules/auth';
import {
  AddBatchButton,
  BatchFilterBar,
  batchFiltersSchema,
  BatchTable,
  listBatches,
  listCourses,
} from '@/modules/batches';
import { ExportButton, PageHeader } from '@/modules/core/components';
import { flatParams } from '@/modules/core/utils';
import { sendNewBatchLink } from '../../_jobs/actions';

export default async function BatchesPage({ searchParams }: PageProps<'/batches'>) {
  const user = await requireUser();
  const canEdit = ADMIN_ONLY.includes(user.role);
  const canAct = CAN_ACT.includes(user.role); // ADMIN ⊂ CAN_ACT, so canEdit implies canAct
  const filters = batchFiltersSchema.parse(flatParams(await searchParams));
  const [result, courses] = await Promise.all([listBatches(filters), listCourses()]);

  return (
    <>
      <PageHeader
        title="Batches"
        description="Class timings, seats and class links"
        actions={
          canAct && (
            <>
              <ExportButton href="/api/admin/export/batches" />
              {canEdit && <AddBatchButton courses={courses} />}
            </>
          )
        }
      />
      <BatchFilterBar courses={courses} />
      <BatchTable
        data={result.items}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        courses={courses}
        canEdit={canEdit}
        sendNewLink={sendNewBatchLink}
      />
    </>
  );
}
