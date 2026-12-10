import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const FAST_MODEL = 'gemini-3.5-flash-lite';
const BALANCED_MODEL = 'gemini-4-hydrogen';

function resolveModel(requested: unknown): string {
  return requested === BALANCED_MODEL ? BALANCED_MODEL : FAST_MODEL;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface LineageTurn {
  question: string;
  answer: string;
  branchType: 'root' | 'followup' | 'excerpt';
  quoteText?: string;
}

interface ChatStreamBody {
  question?: unknown;
  branchType?: unknown;
  quoteText?: unknown;
  lineage?: unknown;
  model?: unknown;
}

const SYSTEM_INSTRUCTION = `You are a clear, sharp thinking partner inside Canopy, a spatial branching thought canvas.
Your answers are read as visual cards on an infinite canvas, where the user can branch off your full answer or highlight any specific word or sentence to ask a focused follow-up question.

Guidelines:
- Give direct, insightful, well-structured answers using clean Markdown (short paragraphs, bold key terms, bullet lists, or code blocks when relevant).
- Aim for crisp depth (roughly 140 to 320 words unless the user asks for an exhaustive treatise or full code) so each node stays scannable while sparking curiosity.
- Use concrete terms and clear mental models that reward clicking or highlighting to explore deeper.
- When the user branches from a specific highlighted excerpt, address that exact word, phrase, or sentence directly first, connecting it back to the surrounding thread context.
- Never mention being an AI assistant or add filler sign-offs like "Let me know if you have more questions!"`;

function formatUserPrompt(
  question: string,
  branchType: 'root' | 'followup' | 'excerpt',
  quoteText?: string,
): string {
  if (branchType === 'excerpt' && quoteText && quoteText.trim().length > 0) {
    return `Regarding this specific excerpt from your previous answer:\n> "${quoteText.trim()}"\n\nMy question: ${question.trim()}`;
  }
  return question.trim();
}

function formatGeminiError(error: unknown): {
  message: string;
  retryDelaySec?: number;
  isRateLimit: boolean;
} {
  const raw = error instanceof Error ? error.message : String(error);
  let extracted = raw;

  for (let i = 0; i < 3; i++) {
    try {
      const parsed = JSON.parse(extracted) as {
        error?: { message?: string; code?: number; status?: string };
        message?: string;
      };
      const next = parsed?.error?.message ?? parsed?.message;
      if (typeof next === 'string' && next.trim()) {
        extracted = next.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  const isRateLimit =
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    extracted.toLowerCase().includes('quota') ||
    extracted.toLowerCase().includes('rate limit');

  const retryMatch =
    raw.match(/retry in\s+(\d+(?:\.\d+)?)s/i) ??
    raw.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  const retryDelaySec = retryMatch ? Math.ceil(Number(retryMatch[1])) : undefined;

  if (isRateLimit) {
    const waitHint = retryDelaySec
      ? `Please wait about ${retryDelaySec} seconds and click Retry.`
      : 'Please wait a moment and click Retry.';
    return {
      isRateLimit: true,
      retryDelaySec,
      message: `API rate limit reached on the current tier. ${waitHint} You can switch to Fast mode in the sidebar or attach a billing-enabled API key in Settings > Secrets.`,
    };
  }

  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return {
      isRateLimit: false,
      message:
        'Your Gemini API key could not be verified. Please check it in the Settings > Secrets panel.',
    };
  }

  return {
    isRateLimit: false,
    message: extracted.slice(0, 280) || 'Failed to generate AI response. Please try again.',
  };
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/chat/stream', async (req: Request, res: Response) => {
    const body = req.body as ChatStreamBody;

    const question = typeof body.question === 'string' ? body.question.trim() : '';
    const branchType =
      body.branchType === 'root' || body.branchType === 'followup' || body.branchType === 'excerpt'
        ? body.branchType
        : 'root';
    const quoteText = typeof body.quoteText === 'string' ? body.quoteText.trim().slice(0, 1200) : '';
    const rawLineage = Array.isArray(body.lineage) ? body.lineage : [];
    const selectedModel = resolveModel(body.model);

    if (!question || question.length > 4000) {
      res.status(400).json({ error: 'Please provide a question between 1 and 4,000 characters.' });
      return;
    }

    const lineage: LineageTurn[] = rawLineage
      .slice(-12)
      .filter(
        (item): item is LineageTurn =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as LineageTurn).question === 'string' &&
          typeof (item as LineageTurn).answer === 'string',
      )
      .map((item) => ({
        question: item.question.slice(0, 4000),
        answer: item.answer.slice(0, 16000),
        branchType:
          item.branchType === 'followup' || item.branchType === 'excerpt' ? item.branchType : 'root',
        quoteText: typeof item.quoteText === 'string' ? item.quoteText.slice(0, 1200) : undefined,
      }));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const ai = getAiClient();
      const contents: Content[] = [];

      for (const turn of lineage) {
        contents.push({
          role: 'user',
          parts: [{ text: formatUserPrompt(turn.question, turn.branchType, turn.quoteText) }],
        });
        if (turn.answer.trim()) {
          contents.push({
            role: 'model',
            parts: [{ text: turn.answer }],
          });
        }
      }

      contents.push({
        role: 'user',
        parts: [{ text: formatUserPrompt(question, branchType, quoteText) }],
      });

      const runStream = (modelName: string) =>
        ai.models.generateContentStream({
          model: modelName,
          contents,
          config:
            modelName === BALANCED_MODEL
              ? {
                  systemInstruction: SYSTEM_INSTRUCTION,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                }
              : {
                  systemInstruction: SYSTEM_INSTRUCTION,
                },
        });

      let stream;
      try {
        stream = await runStream(selectedModel);
      } catch (firstError) {
        const info = formatGeminiError(firstError);
        if (info.isRateLimit && selectedModel !== FAST_MODEL && !res.writableEnded) {
          // Immediately fall back to Flash Lite when Balanced hits the strict 5 RPM cap
          stream = await runStream(FAST_MODEL);
        } else if (
          info.isRateLimit &&
          info.retryDelaySec &&
          info.retryDelaySec <= 12 &&
          !res.writableEnded
        ) {
          await waitMs((info.retryDelaySec + 1) * 1000);
          if (res.writableEnded) return;
          stream = await runStream(selectedModel);
        } else {
          throw firstError;
        }
      }

      for await (const chunk of stream) {
        if (res.writableEnded) break;
        const text = chunk.text;
        if (text) {
          sendEvent({ text });
        }
      }

      sendEvent({ done: true });
      res.end();
    } catch (error) {
      console.error('Gemini stream error:', error);
      const { message } = formatGeminiError(error);
      sendEvent({ error: message });
      res.end();
    }
  });

  app.post('/api/chat/title', async (req: Request, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 500) : '';
    if (!question) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }

    try {
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: FAST_MODEL,
        contents: `Create a crisp 2 to 5 word title for a thinking canvas that starts with this question. Return ONLY the title text, no quotes or punctuation at the end:\n\n${question}`,
      });
      const title = (response.text ?? '').replace(/^["'\s]+|["'\s.]+$/g, '').slice(0, 80);
      res.json({ title: title || question.slice(0, 48) });
    } catch (error) {
      console.error('Title generation error:', error);
      res.json({ title: question.slice(0, 48) });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Canopy server running on http://localhost:${PORT}`);
  });
}

startServer();
