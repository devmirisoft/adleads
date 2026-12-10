// Public API of this module — import from '@/modules/dashboard' only. Read-only reports.
export {
  clicksByHour,
  getBatchPreference,
  getClassLinkClicks,
  getCourseBreakdown,
  getFunnel,
  getLeadsByAd,
  getStats,
  periodRange,
  resolvePeriod,
  resolveRange,
  type AdRow,
  type ClickerRow,
  type CourseRow,
  type Range,
} from './services/reports';
export { ClickersTable, ClickHoursTable } from './components/ClassLinkClicks';
export { INSIGHT_PERIODS } from './constants';
export { CourseBreakdownTable, type StageColumn } from './components/CourseBreakdownTable';
export { FunnelCard } from './components/FunnelCard';
export { LeadsByAdTable } from './components/LeadsByAdTable';
