import { AiMark } from '@/components/common/AiMark';
import { Antigravity } from '@/components/design/Antigravity';
import { QuestionChip } from './QuestionChip';

/** Starter questions for a new conversation. */
const STARTER_QUESTIONS = [
  'Which apps renew this month?',
  'Who left but still has seats?',
  'Are we paying for licences nobody uses?',
  'How much can we save?',
  'What software are we paying for?',
  'Which contracts end in the next 90 days?',
] as const;

interface ChatEmptyProps {
  firstName: string | undefined;
  onAsk: (question: string) => void;
  disabled?: boolean;
}

/** Antigravity colours (React Bits defaults), kept visible on the light page by lightMode. */
const FIELD_COLORS = ['#6E4848', '#FED7A5', '#9E6752'];

/**
 * Starter questions for a new conversation, on an "Antigravity" particle field that fills the
 * space between the header and the question box (the page's <main> is the positioned parent).
 * Decoration only: the field sits behind everything and never takes clicks.
 */
export function ChatEmpty({ firstName, onAsk, disabled }: ChatEmptyProps) {
  return (
    <>
      <div aria-hidden="true" className="ask-field pointer-events-none absolute inset-0 -z-10">
        <Antigravity
          colors={FIELD_COLORS}
          count={1500}
          magnetRadius={9}
          ringRadius={7}
          particleSize={0.9}
          autoAnimate
          lightMode
        />
      </div>
      <div className="ask-empty relative mx-auto grid w-full max-w-3xl flex-1 content-center justify-items-center gap-6 px-4 py-10 text-center sm:py-16">
        {/* SpendWise AI mark: the brand tile with a glowing aura (styles: .ask-mark in design.css) */}
        <span aria-hidden="true" className="ask-mark relative grid size-16 place-items-center">
          <span className="ask-mark-aura" />
          <span className="ask-mark-tile relative grid size-12 place-items-center rounded-[14px] text-white">
            <AiMark className="size-7" />
          </span>
        </span>
        <h2 className="font-heading text-[26px] font-semibold leading-tight text-balance">
          What would you like to know{firstName ? `, ${firstName}` : ''}?
        </h2>
        <ul aria-label="Suggested questions" className="flex flex-wrap justify-center gap-3">
          {STARTER_QUESTIONS.map((q) => (
            <li key={q}>
              <QuestionChip onClick={() => onAsk(q)} disabled={disabled}>
                {q}
              </QuestionChip>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
