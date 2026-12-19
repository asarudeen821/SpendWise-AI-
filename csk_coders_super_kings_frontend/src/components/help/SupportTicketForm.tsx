import { useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, ImagePlus, Paperclip, X } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ApiError } from '@/api/api';
import {
  collectBrowserInfo,
  createSupportTicket,
  SCREENSHOT_MAX_BYTES,
  SCREENSHOT_TYPES,
  SUPPORT_TOPIC_VALUES,
  SUPPORT_TOPICS,
  type SupportTicket,
} from '@/api/help';
import { FormError } from '@/components/auth/FormError';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { formatDate } from '@/lib/formatDate';
import { SUPPORT_CONTACT } from '@/lib/helpStatic';
import { cn } from '@/lib/utils';

const MESSAGE_MIN = 10;
const MESSAGE_MAX = 2000;

// Same rules as the API (POST /api/support/tickets), so most mistakes are caught before sending
const ticketSchema = z.object({
  topic: z.enum(SUPPORT_TOPIC_VALUES, 'Choose what your message is about.'),
  message: z
    .string()
    .trim()
    .min(MESSAGE_MIN, `Please tell us a little more (at least ${MESSAGE_MIN} characters).`)
    .max(MESSAGE_MAX, 'Please keep your message under 2,000 characters.'),
});

type TicketFormValues = z.infer<typeof ticketSchema>;

interface SupportTicketFormProps {
  /** The company the user has open. Sent as X-Merchant-Id by the API client, shown here only. */
  companyName?: string;
  /** The screen the user is on, sent in the browser details. */
  fromPath: string;
}

const isAllowedImage = (type: string) => (SCREENSHOT_TYPES as readonly string[]).includes(type);

export function SupportTicketForm({ companyName, fromPath }: SupportTicketFormProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<SupportTicket | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors },
  } = useForm<TicketFormValues>({
    resolver: zodResolver(ticketSchema),
    defaultValues: { topic: SUPPORT_TOPICS[0].value, message: '' },
  });

  const messageLength = (useWatch({ control, name: 'message' }) ?? '').trim().length;

  const mutation = useMutation({
    mutationFn: (values: TicketFormValues) =>
      createSupportTicket({
        topic: values.topic,
        message: values.message,
        screenshot,
        browser: collectBrowserInfo(fromPath),
      }),
    onSuccess: (ticket) => {
      setSubmittedTicket(ticket);
      toast.success(`Support ticket ${ticket.ticketNumber} sent`);
    },
    onError: (err) => {
      // Put the API's field messages next to the fields they belong to
      if (!(err instanceof ApiError) || !err.fields) return;
      const { topic, message, screenshot: shot } = err.fields;
      if (topic) setError('topic', { message: topic });
      if (message) setError('message', { message });
      if (shot) setFileError(shot);
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isAllowedImage(file.type)) {
      setFileError('Screenshot must be a PNG or JPG image.');
      return;
    }
    if (file.size > SCREENSHOT_MAX_BYTES) {
      setFileError('Screenshot must be 5 MB or smaller.');
      return;
    }

    setFileError(null);
    setScreenshot(file);
  };

  const handleRemoveScreenshot = () => {
    if (!screenshot) return;
    const previous = screenshot;
    setScreenshot(null);
    toast('Screenshot removed', {
      action: { label: 'Undo', onClick: () => setScreenshot(previous) },
    });
  };

  const handleSendAnother = () => {
    setSubmittedTicket(null);
    setScreenshot(null);
    setFileError(null);
    mutation.reset();
    reset({ topic: SUPPORT_TOPICS[0].value, message: '' });
  };

  if (submittedTicket) {
    return (
      <Card className="p-5 sm:p-6">
        <div className="flex items-start gap-3" role="status">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-foreground">
              Thanks, we&apos;ve got your message
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Your ticket number is{' '}
              <span className="font-semibold text-foreground">{submittedTicket.ticketNumber}</span>{' '}
              (logged {formatDate(submittedTicket.createdAt)}). We&apos;ve emailed you a copy and
              will reply by email within 1 working day.
            </p>
            <div className="mt-4">
              <Button type="button" variant="outline" size="sm" onClick={handleSendAnother}>
                Send another
              </Button>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  // Field problems are shown next to their fields; this line is for everything else (429, network...)
  const err = mutation.error;
  const serverError =
    err instanceof ApiError
      ? err.fields && Object.keys(err.fields).length > 0
        ? 'Please check the highlighted fields.'
        : err.message
      : err
        ? 'Could not send your message. Please try again.'
        : undefined;

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-base font-semibold text-foreground">Still stuck? Ask a person</h2>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {SUPPORT_CONTACT.replyTime}{' '}
        {companyName
          ? `We'll see that you were in ${companyName}, and the page you came from.`
          : "We'll see the page you came from."}
      </p>

      <form
        className="mt-4 grid gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
        noValidate
      >
        <FormError>{serverError}</FormError>

        <div className="grid gap-1.5">
          <Label htmlFor="support-topic">What is it about?</Label>
          <NativeSelect
            id="support-topic"
            aria-invalid={Boolean(errors.topic)}
            aria-describedby={errors.topic ? 'support-topic-error' : undefined}
            {...register('topic')}
          >
            {SUPPORT_TOPICS.map((topic) => (
              <option key={topic.value} value={topic.value}>
                {topic.label}
              </option>
            ))}
          </NativeSelect>
          {errors.topic && (
            <p id="support-topic-error" className="text-xs text-danger" role="alert">
              {errors.topic.message}
            </p>
          )}
        </div>

        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="support-message">Tell us what happened</Label>
            <span
              className={cn(
                'text-xs tabular-nums',
                messageLength > MESSAGE_MAX ? 'text-danger' : 'text-muted-foreground',
              )}
              aria-hidden="true"
            >
              {messageLength.toLocaleString('en-IN')} / 2,000
            </span>
          </div>
          <textarea
            id="support-message"
            rows={4}
            placeholder="For example: the Adobe seat count shows 120 but we have 110"
            aria-invalid={Boolean(errors.message)}
            aria-describedby={errors.message ? 'support-message-error' : undefined}
            className={cn(
              'w-full resize-y rounded-control border border-input bg-card p-3 text-sm text-foreground',
              'placeholder:text-muted-foreground/70',
              'focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25',
              'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger/25',
            )}
            {...register('message')}
          />
          {errors.message && (
            <p id="support-message-error" className="text-xs text-danger" role="alert">
              {errors.message.message}
            </p>
          )}
        </div>

        {fileError && (
          <p className="text-xs text-danger" role="alert">
            {fileError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept={SCREENSHOT_TYPES.join(',')}
              className="sr-only"
              tabIndex={-1}
              onChange={handleFileChange}
              aria-label="Add a screenshot (PNG or JPG, up to 5 MB)"
            />
            {screenshot ? (
              <div className="inline-flex h-10 max-w-[240px] items-center gap-2 rounded-control border border-border bg-background px-3 text-xs text-foreground">
                <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{screenshot.name}</span>
                <button
                  type="button"
                  onClick={handleRemoveScreenshot}
                  aria-label="Remove screenshot"
                  className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-dashed text-muted-foreground hover:text-foreground"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus className="size-4" aria-hidden="true" />
                <span>Add a screenshot</span>
              </Button>
            )}
            <span className="text-xs text-muted-foreground">PNG or JPG, up to 5 MB</span>
          </div>

          <Button type="submit" size="sm" disabled={mutation.isPending}>
            {mutation.isPending ? 'Sending…' : 'Send message'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
