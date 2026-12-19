import { useQuery } from '@tanstack/react-query';
import { assistantKeys, getConversation, listConversations } from '@/api/assistant';
import { getNavCounts, navKeys } from '@/api/nav';
import { useSession } from './useSession';

/** Past conversations for the current company, newest first. */
export function useConversations() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: assistantKeys.conversations(companyId),
    queryFn: ({ signal }) => listConversations(signal),
    enabled: companyId !== null,
  });
}

/** One past conversation with its messages. Pass undefined to load nothing. */
export function useConversation(id: string | undefined) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: assistantKeys.conversation(companyId, id ?? ''),
    queryFn: ({ signal }) => getConversation(id ?? '', signal),
    enabled: companyId !== null && id !== undefined,
  });
}

/** Sidebar badge numbers. Badges simply stay empty while loading or if this fails. */
export function useNavCounts() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: navKeys.counts(companyId),
    queryFn: ({ signal }) => getNavCounts(signal),
    enabled: companyId !== null,
    staleTime: 60_000,
  });
}
