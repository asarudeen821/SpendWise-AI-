import { useLocation } from 'react-router-dom';
import { helpCameFrom, paths, type HelpLocationState } from '@/lib/paths';

/**
 * State for a link to /help: the screen the user is on now, so a support ticket can say
 * where they came from. On /help itself it keeps the page they originally came from.
 */
export function useHelpLinkState(): HelpLocationState {
  const location = useLocation();
  if (location.pathname === paths.help) {
    return { from: helpCameFrom(location.state) ?? undefined };
  }
  return { from: `${location.pathname}${location.search}` };
}
