import type { MetaTemplate } from '@/lib/whatsapp/types';
import type { ApprovedTemplate } from '../types';

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;
const HAS_PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;
const SUPPORTED_HEADERS = ['TEXT', 'IMAGE'];
const SUPPORTED_BUTTONS = ['QUICK_REPLY', 'URL', 'PHONE_NUMBER'];
const lower = (s: string) => s.toLowerCase().replaceAll('_', ' ');

/** "first_name" and "1" from "Hi {{first_name}}… {{1}}", each once, in sending order. */
function placeholdersIn(text: string, named: boolean): string[] {
  const keys = [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))];
  return named ? keys : keys.sort((a, b) => Number(a) - Number(b));
}

/** The key a URL button's {{1}} is filled under: "button_0" for the first button. */
const buttonKey = (index: number) => `button_${index}`;

/** Meta's description of a template → what Daily messages needs to show and send it. */
export function toApprovedTemplate(t: MetaTemplate): ApprovedTemplate {
  const part = (type: string) => t.components.find((c) => c.type === type);
  const header = part('HEADER');
  const body = part('BODY')?.text ?? '';
  const buttons = part('BUTTONS')?.buttons ?? [];
  const named = t.parameterFormat === 'NAMED';
  const urlButtons = buttons.flatMap((b, i) =>
    b.type === 'URL' && b.url && HAS_PLACEHOLDER.test(b.url) ? [buttonKey(i)] : [],
  );

  const format = header?.format ?? (header ? 'TEXT' : 'NONE');
  const oddButton = buttons.find((b) => !SUPPORTED_BUTTONS.includes(b.type));
  const unsupported =
    t.category === 'AUTHENTICATION'
      ? 'Login-code templates can’t be scheduled.'
      : format !== 'NONE' && !SUPPORTED_HEADERS.includes(format)
        ? `${lower(format)[0].toUpperCase()}${lower(format).slice(1)} headers aren’t supported yet.`
        : header?.text && HAS_PLACEHOLDER.test(header.text)
          ? 'Headers with a placeholder aren’t supported yet.'
          : oddButton
            ? `“${lower(oddButton.type)}” buttons aren’t supported yet.`
            : undefined;

  return {
    name: t.name,
    lang: t.language,
    category: t.category,
    header: format,
    ...(header?.text && { headerText: header.text }),
    body,
    ...(part('FOOTER')?.text && { footer: part('FOOTER')!.text }),
    buttons: buttons.map((b) => ({ type: b.type, text: b.text, ...(b.url && { url: b.url }) })),
    named,
    placeholders: [...placeholdersIn(body, named), ...urlButtons],
    ...(unsupported && { unsupported }),
  };
}
