import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import type { SignUpResponse } from '@/api/auth';
import { useSignUp } from '@/hooks/useSignUp';
import { paths } from '@/lib/paths';
import {
  ACCOUNT_FIELDS,
  signUpDefaults,
  signUpSchema,
  toSignUpRequest,
  type SignUpFormValues,
  type SignUpValues,
} from '@/lib/validation/signUp';
import { EmailCodeStep } from './EmailCodeStep';
import { SignUpAccountStep, type StepFocus } from './SignUpAccountStep';
import { SignUpCompanyStep } from './SignUpCompanyStep';

type Stage = 'account' | 'company' | 'code';

type StepMessage = { tone: 'danger' | 'warning'; text: string };

const MESSAGES = {
  network: {
    tone: 'danger',
    text: "We couldn't reach SpendWise. Check your connection and try again.",
  },
  expired: {
    tone: 'warning',
    text: 'That code has expired. Select Set up my company to get a new one.',
  },
  locked: {
    tone: 'warning',
    text: 'Too many wrong codes. Select Set up my company to get a new one.',
  },
} as const satisfies Record<string, StepMessage>;

/**
 * Sign up: step 1 (account) → step 2 (company) → email code → /onboarding.
 * One form holds both steps, so Back and Continue never lose what was typed.
 */
export function SignUpForm() {
  const form = useForm<SignUpFormValues, unknown, SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: signUpDefaults,
  });
  const { submit, isPending } = useSignUp();
  const [stage, setStage] = useState<Stage>('account');
  const [focusTarget, setFocusTarget] = useState<StepFocus>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [message, setMessage] = useState<StepMessage | null>(null);
  const [pending, setPending] = useState<SignUpResponse | null>(null);

  const goTo = (next: Stage, focus: StepFocus = 'heading') => {
    setStage(next);
    setFocusTarget(focus);
  };

  const onContinue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const valid = await form.trigger([...ACCOUNT_FIELDS], { shouldFocus: true });
    if (!valid) return;
    if (emailTaken) {
      form.setFocus('email');
      return;
    }
    goTo('company');
  };

  const create = async (values: SignUpValues) => {
    setMessage(null);
    const result = await submit(toSignUpRequest(values));
    if (result.ok) {
      setPending(result.data);
      setStage('code');
    } else if (result.error === 'emailTaken') {
      setEmailTaken(true);
      goTo('account', 'email');
    } else {
      setMessage(MESSAGES.network);
    }
  };
  const onCreate = (event: FormEvent<HTMLFormElement>) => form.handleSubmit(create)(event);

  return (
    <>
      {stage === 'account' && (
        <SignUpAccountStep
          form={form}
          onContinue={(event) => void onContinue(event)}
          emailTaken={emailTaken}
          onEmailEdited={() => setEmailTaken(false)}
          focusOnOpen={focusTarget}
        />
      )}

      {stage === 'company' && (
        <SignUpCompanyStep
          form={form}
          onSubmit={(event) => void onCreate(event)}
          onBack={() => {
            setMessage(null);
            goTo('account');
          }}
          isPending={isPending}
          message={message}
          focusHeading={focusTarget === 'heading'}
        />
      )}

      {stage === 'code' && pending && (
        <EmailCodeStep
          signupId={pending.signupId}
          email={pending.email}
          resendAfterSec={pending.resendAfterSec}
          onUseDifferentEmail={() => {
            setPending(null);
            goTo('account', 'email');
          }}
          onRestart={(reason) => {
            setPending(null);
            setMessage(MESSAGES[reason]);
            goTo('company');
          }}
        />
      )}

      {stage !== 'code' && (
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Already have an account?{' '}
          <Link
            to={paths.login}
            className="rounded-sm font-semibold text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Sign in
          </Link>
        </p>
      )}
    </>
  );
}
