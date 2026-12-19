import { useCallback } from 'react';
import { toast } from 'sonner';
import { sendFeedback, type Feedback } from '@/api/assistant';

/**
 * "Helpful? Yes / No". Shows the choice at once, saves it, and offers Undo.
 * If saving fails the choice is put back and the person is told.
 */
export function useFeedback(setFeedback: (answerId: string, feedback: Feedback) => void) {
  return useCallback(
    (answerId: string, previous: Feedback, next: Feedback) => {
      const save = async (value: Feedback, before: Feedback) => {
        setFeedback(answerId, value);
        try {
          await sendFeedback(answerId, value);
          return true;
        } catch {
          setFeedback(answerId, before);
          toast.error("Couldn't save your feedback. Try again.");
          return false;
        }
      };

      void save(next, previous).then((ok) => {
        if (!ok || next === null) return;
        toast.success('Thanks for your feedback', {
          action: { label: 'Undo', onClick: () => void save(previous, next) },
        });
      });
    },
    [setFeedback],
  );
}
