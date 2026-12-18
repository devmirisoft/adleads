// Public API of this module — import from '@/modules/leads' only.
export { transition, IllegalTransitionError, type Actor } from './services/transition';
export { upsertLead, type InboundSender } from './services/upsertLead';
export {
  countInbox,
  exportLeads,
  findLeadIdByPhone,
  getLeadDetail,
  listInbox,
  listLeads,
  type LeadDetail,
  type LeadListItem,
} from './services/queries';
export {
  assignLeads,
  changeStatus,
  resolveLead,
  setCalled,
  setDelivered,
  updateNotes,
} from './services/actions';
export {
  AGE_HOURS,
  AGE_LABEL,
  canTransition,
  LEAD_AGES,
  LEAD_STAGE_KEYS,
  LEAD_STAGES,
  LEAD_STATUS,
  LEAD_TRANSITIONS,
  MANUAL_STATUS_TARGETS,
  SOURCE_LABEL,
  type LeadAge,
  type LeadStage,
  type LeadStatus,
} from './constants/statuses';
export { leadFiltersSchema, type LeadFilters } from './types';
export { DeliveryToggle } from './components/DeliveryToggle';
export { ImportLeadsDialog } from './components/ImportLeadsDialog';
export { InboxTable } from './components/InboxTable';
export { LeadFilters as LeadFilterBar } from './components/LeadFilters';
export { LeadsTable } from './components/LeadsTable';
export { ageRange, leadName } from './utils';
export { LeadStatusControl } from './components/LeadStatusControl';
export { LeadTimeline } from './components/LeadTimeline';
export { NotesForm } from './components/NotesForm';
export { ResolveButton } from './components/ResolveButton';
