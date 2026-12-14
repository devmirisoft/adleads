'use client';

import { useState, useTransition } from 'react';
import { Loader2, Upload } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  FormActions,
  FormField,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@/modules/core/components';
import { importLeads, type ImportSummary } from '../services/importLeads';

const MAX_FILE_BYTES = 1_000_000; // Next's server action body limit is 1 MB

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function summaryToast({ created, existing, repeated, invalid }: ImportSummary) {
  const rows = invalid.slice(0, 10).join(', ') + (invalid.length > 10 ? '…' : '');
  const description = [
    existing && `${plural(existing, 'number')} already in leads`,
    repeated && `${plural(repeated, 'row')} repeated a number`,
    invalid.length && `${plural(invalid.length, 'row')} with no valid phone number (${rows})`,
  ]
    .filter(Boolean)
    .join(' · ');
  const show = created ? toast.success : toast.warning;
  show(created ? `Imported ${plural(created, 'lead')}` : 'No new leads imported', {
    description: description || undefined,
  });
}

/** "Import leads" from an .xlsx / .csv file or a Google Sheets link (Name, Phone number, Age). */
export function ImportLeadsDialog() {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get('file');
    if (file instanceof File && file.size > MAX_FILE_BYTES) {
      return void toast.error('That file is over 1 MB. Split it, or import it as a Google Sheet.');
    }
    start(async () => {
      const res = await importLeads(form);
      if (!res.ok) return void toast.error(res.error);
      summaryToast(res.data);
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="size-4" aria-hidden />
          Import leads
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import leads</DialogTitle>
          <DialogDescription>
            The first row must name the columns: Phone number (required), Name and Age. Numbers
            already in leads are skipped.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {/* Only the open tab is rendered, so the form sends either the file or the link. */}
          <Tabs defaultValue="file">
            <TabsList>
              <TabsTrigger value="file">Excel file</TabsTrigger>
              <TabsTrigger value="sheet">Google Sheet</TabsTrigger>
            </TabsList>
            <TabsContent value="file" className="pt-2">
              <FormField id="import-file" label="File" required help=".xlsx or .csv, up to 1 MB.">
                <Input
                  id="import-file"
                  name="file"
                  type="file"
                  accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  required
                />
              </FormField>
            </TabsContent>
            <TabsContent value="sheet" className="pt-2">
              <FormField
                id="import-url"
                label="Google Sheets link"
                required
                help='In Google Sheets, click Share and set General access to "Anyone with the link".'
              >
                <Input
                  id="import-url"
                  name="url"
                  type="url"
                  placeholder="https://docs.google.com/spreadsheets/d/…"
                  required
                />
              </FormField>
            </TabsContent>
          </Tabs>
          <FormActions>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Import leads
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
