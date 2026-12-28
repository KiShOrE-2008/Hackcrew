/*
 * One question to an open AI model on Groq (console.groq.com), answered as JSON in a fixed shape. Used only when
 * someone presses an AI button (routes/ai.ts). Each model has its own small free limit, so when one is used up the
 * next is tried.
 */
import { z } from 'zod';
import { env } from './env.js';

// Together below the 30 seconds a request may take on Vercel
const TIMEOUTS_MS = [15_000, 9_000];
// The free plan counts the question and this together, against 8,000 tokens a minute
const MAX_ANSWER_TOKENS = 3000;

/** Every model has reached its limit */
export class AiBusy extends Error {}

const answerSchema = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1) });

/** Asks for JSON matching `shape`. Groq needs every field required, so shapes have no optional fields or limits */
export async function askGroq<T extends z.ZodType>(name: string, shape: T, instructions: string, material: string): Promise<z.infer<T>> {
  const { $schema: _, ...schema } = z.toJSONSchema(shape);
  let busy = false;
  let last: unknown;
  for (const [i, model] of env.groqModels.slice(0, TIMEOUTS_MS.length).entries()) {
    try {
      const res = await fetch(`${env.groqApiUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.groqApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: instructions },
            { role: 'user', content: material },
          ],
          response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
          max_completion_tokens: MAX_ANSWER_TOKENS,
          temperature: 0.4,
          ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
        }),
        signal: AbortSignal.timeout(TIMEOUTS_MS[i]),
      });
      if (res.status === 429) {
        busy = true;
        continue;
      }
      // Groq's explanation can quote the question, which does not belong in the logs
      if (!res.ok) throw new Error(`Groq answered ${res.status} for ${model}`);
      return shape.parse(JSON.parse(answerSchema.parse(await res.json()).choices[0].message.content ?? ''));
    } catch (err) {
      last = err instanceof z.ZodError || err instanceof SyntaxError ? new Error(`${model} did not answer in the asked shape`) : err;
    }
  }
  if (busy && !last) throw new AiBusy();
  throw last ?? new Error('No Groq model is set');
}
