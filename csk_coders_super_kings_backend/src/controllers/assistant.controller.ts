import type { Request, Response } from 'express';
import { audit } from '../lib/audit';
import * as askService from '../services/assistant/ask.service';
import * as service from '../services/assistant/conversations.service';
import type { FeedbackBody } from '../validators/assistant';

export const ask = (req: Request, res: Response) => askService.ask(req, res);

export const listConversations = async (req: Request, res: Response) => {
  res.json(await service.listConversations(req.db, req.user.id, req.valid.query as { limit: number; cursor?: string }));
};

export const getConversation = async (req: Request, res: Response) => {
  const { id } = req.valid.params as { id: string };
  res.json(await service.getConversation(req.db, req.user.id, id));
};

export const feedback = async (req: Request, res: Response) => {
  const { messageId, helpful } = req.valid.body as FeedbackBody;
  const { message, before } = await service.setFeedback(req.db, req.user.id, messageId, helpful);
  await audit(
    req,
    'assistant.feedback',
    'AssistantMessage',
    message.id,
    helpful === null ? 'Cleared feedback on an answer' : helpful ? 'Marked an answer as helpful' : 'Marked an answer as not helpful',
    { before, after: helpful, provider: message.provider },
  );
  res.status(204).end();
};
