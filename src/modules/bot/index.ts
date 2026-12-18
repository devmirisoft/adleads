// Public API of this module — import from '@/modules/bot' only. Nothing but the app layer imports bot.
export { handleInbound } from './services/engine';
export { askCourseOnDay7 } from './services/courseQuestion';
export { runNudges } from './services/nudges';
export {
  listQuestions,
  scriptPreview,
  type OptionsPreview,
  type ScriptQuestion,
} from './services/script';
export { saveQuestionAction } from './services/actions';
export { QuestionEditor } from './components/QuestionEditor';
export type { BotStep, StepKey, StepResult } from './types';
