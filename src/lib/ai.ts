import type { BranchType, ThoughtNode } from '../types';

export type ModelId = 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen';

export interface StreamBranchParams {
  question: string;
  branchType: BranchType;
  quoteText?: string;
  lineage: ThoughtNode[];
  model: ModelId;
  signal?: AbortSignal;
  onChunk: (accumulatedText: string) => void;
}

export async function streamBranchAnswer({
  question,
  branchType,
  quoteText,
  lineage,
  model,
  signal,
  onChunk,
}: StreamBranchParams): Promise<string> {
  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      branchType,
      quoteText: quoteText ?? '',
      model,
      lineage: lineage.map((node) => ({
        question: node.question,
        answer: node.answer,
        branchType: node.branchType,
        quoteText: node.quoteText,
      })),
    }),
    signal,
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // Fallback to default message
    }
    throw new Error(message);
  }

  if (!response.body) {
    throw new Error('Server did not return a readable stream.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      let parsed: { text?: string; done?: boolean; error?: string };
      try {
        parsed = JSON.parse(jsonStr) as { text?: string; done?: boolean; error?: string };
      } catch {
        continue;
      }

      if (parsed.error) {
        throw new Error(parsed.error);
      }
      if (parsed.text) {
        accumulated += parsed.text;
        onChunk(accumulated);
      }
      if (parsed.done) {
        return accumulated;
      }
    }
  }

  return accumulated;
}

export async function generateCanvasTitle(question: string): Promise<string> {
  try {
    const response = await fetch('/api/chat/title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    if (!response.ok) return question.slice(0, 48);
    const data = (await response.json()) as { title?: string };
    return data.title?.trim() || question.slice(0, 48);
  } catch {
    return question.slice(0, 48);
  }
}
