import type { Metadata } from 'next';
import { z } from 'zod';
import { DateTime } from '@/modules/core/components';
import { CLASS_BUFFER_MINUTES } from '@/modules/enrollments';
import { WhatsAppButton } from '@/modules/marketing';

export const metadata: Metadata = { title: 'Your next class', robots: { index: false } };

// Where /j/<id> sends a tap outside class time. `at` = the next class's start, set by that redirect.
export default async function NextClassPage({ searchParams }: PageProps<'/j/[id]/next'>) {
  const at = z.iso.datetime().safeParse((await searchParams).at);
  return (
    <>
      <h1>Your class hasn’t started yet</h1>
      <p>
        {at.success && (
          <>
            Your next class is on <DateTime value={at.data} />.{' '}
          </>
        )}
        Your class link opens {CLASS_BUFFER_MINUTES} minutes before each class starts, so tap it
        again then.
      </p>
      <p>Need help? Message us on WhatsApp.</p>
      <div className="mt-6">
        <WhatsAppButton />
      </div>
    </>
  );
}
