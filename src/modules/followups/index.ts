// Public API of this module — import from '@/modules/followups' only.
// Messages sent automatically to leads in a leads-page age tab (see services/run.ts).
export { runFollowUps } from './services/run';
export { sendsRightAway } from './services/rules';
export { listFollowUps, type FollowUpListItem } from './services/queries';
export { FollowUpsCard } from './components/FollowUpsCard';
