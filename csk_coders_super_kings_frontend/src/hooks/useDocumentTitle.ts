import { useEffect } from 'react';

/** Sets the browser tab title, so screen-reader users hear which page they're on. */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · SpendWise AI`;
  }, [title]);
}
