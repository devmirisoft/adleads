'use client';

import { useOptimistic, useTransition } from 'react';
import { Label, Switch, toast } from '@/modules/core/components';
import { setDelivered } from '../services/actions';

/** The lead page's "Delivered" switch. Flips at once; a failure snaps back with a toast. */
export function DeliveryToggle({
  leadId,
  delivered,
  canEdit,
}: {
  leadId: string;
  delivered: boolean;
  canEdit: boolean;
}) {
  const [on, setOptimistic] = useOptimistic(delivered);
  const [pending, start] = useTransition();
  const toggle = (value: boolean) =>
    start(async () => {
      setOptimistic(value);
      const res = await setDelivered(leadId, value);
      if (!res.ok) toast.error(res.error);
    });
  return (
    <div className="flex items-center gap-2">
      <Switch id="delivered" checked={on} onCheckedChange={toggle} disabled={!canEdit || pending} />
      <Label htmlFor="delivered">{on ? 'Delivered' : 'Not delivered'}</Label>
    </div>
  );
}
