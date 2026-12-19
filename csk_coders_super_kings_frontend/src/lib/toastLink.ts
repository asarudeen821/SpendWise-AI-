import { createElement, type MouseEvent } from 'react';
import type { NavigateFunction } from 'react-router-dom';

/**
 * A link for a toast's description. The app's <Toaster> sits outside the router, so a router
 * <Link> would throw there: this is a plain <a> that still moves inside the app when clicked.
 */
export const toastLink = (navigate: NavigateFunction, to: string, label: string) =>
  createElement(
    'a',
    {
      href: to,
      className: 'font-medium text-primary underline',
      onClick: (e: MouseEvent) => {
        e.preventDefault();
        navigate(to);
      },
    },
    label,
  );
