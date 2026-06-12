import { describe, expect, it, vi } from 'vitest';
import { extractCritiqueJson, OpenRouterProvider } from '../src/llm/openrouter.js';

function providerWith(reply: string, capture?: { body?: any; url?: string; headers?: any }) {
  const fetchImpl = vi.fn(async (url: any, init: any) => {
    if (capture) {
      capture.url = String(url);
      capture.body = JSON.parse(init.body);
      capture.headers = init.headers;
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: reply } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }),
      { status: 200 },
    );
  });
  return new OpenRouterProvider({
    apiKey: 'sk-or-test',
    baseUrl: 'https://openrouter.ai/api/v1',
    generatorModel: 'deepseek/deepseek-chat',
    criticModel: 'qwen/qwen3-vl',
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

describe('OpenRouterProvider', () => {
  it('generates React source through the generator model with system prompt and history', async () => {
    const capture: any = {};
    const provider = providerWith(
      'Bakery hero\n```tsx src/App.tsx\nexport default function App() { return <h1>ok</h1>; }\n```\n```css src/index.css\n@import "tailwindcss";\n```',
      capture,
    );

    const result = await provider.generateHtml({
      brief: 'a bakery page',
      history: [{ id: '1', projectId: 'p', role: 'user', content: 'a bakery page', createdAt: '' }],
      designSystem: null,
    });

    expect(capture.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(capture.headers.Authorization).toBe('Bearer sk-or-test');
    expect(capture.body.model).toBe('deepseek/deepseek-chat');
    expect(capture.body.messages[0].role).toBe('system');
    expect(capture.body.messages[0].content).toContain('React 19');
    expect(capture.body.messages.at(-1)).toMatchObject({ role: 'user', content: 'a bakery page' });

    expect(result.files['src/App.tsx']).toContain('export default function App');
    expect(result.files['src/index.css']).toContain('tailwindcss');
    expect(result.title).toBe('Bakery hero');
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 });
  });

  it('sends both screenshots to the critic model and parses a JSON-in-prose verdict', async () => {
    const capture: any = {};
    const provider = providerWith(
      'Reasoning first: the layout {with braces} is decent but cramped.\n' +
        '{"score": 6, "accept": false, "issues": ["Increase hero size"], "summary": "Cramped."}',
      capture,
    );

    const verdict = await provider.critique({
      brief: 'a bakery page',
      html: '<!DOCTYPE html>',
      screenshots: { desktop: Buffer.from('d'), mobile: Buffer.from('m') },
      axeViolations: ['image-alt (critical): Images must have alt text — 1 node(s)'],
      iteration: 0,
    });

    expect(capture.body.model).toBe('qwen/qwen3-vl');
    const content = capture.body.messages[0].content;
    expect(content.filter((c: any) => c.type === 'image_url')).toHaveLength(2);
    expect(content.at(-1).text).toContain('image-alt');

    expect(verdict).toMatchObject({ score: 6, accept: false, issues: ['Increase hero size'] });
    expect(verdict.usage).toEqual({ inputTokens: 100, outputTokens: 50 });
  });

  it('retries transient 429s with backoff before succeeding', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response('{"error":"rate-limited upstream"}', { status: 429, headers: { 'retry-after': '1' } });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'T\n```tsx src/App.tsx\nexport default function App(){return null;}\n```' } }] }),
        { status: 200 },
      );
    });
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      baseUrl: 'https://openrouter.ai/api/v1',
      generatorModel: 'm',
      criticModel: 'm',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const result = await provider.generateHtml({ brief: 'x', history: [], designSystem: null });
    expect(calls).toBe(2);
    expect(result.files['src/App.tsx']).toContain('App');
  });

  it('extracts a design system via JSON-in-prose reply', async () => {
    const capture: any = {};
    const provider = providerWith(
      'Lifting exact values...\n{"name":"Acme","colors":{"accent":"#0a2540"},"typography":{"heading":"Fraunces","body":"Lora"},"rules":"8px spacing scale."}',
      capture,
    );
    const ds = await provider.extractDesignSystem(':root { --brand: #0a2540; }');
    expect(capture.body.messages[0].content).toContain('Lift EXACT values');
    expect(ds).toMatchObject({ name: 'Acme', colors: { accent: '#0a2540' }, rules: '8px spacing scale.' });
  });

  it('retries the critique once when the critic replies in prose (no JSON)', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      const content =
        calls === 1
          ? 'I will review the design based on the provided criteria. The hierarchy is fine overall.'
          : '{"score": 7, "accept": false, "issues": ["x"], "summary": "converted"}';
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    });
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      baseUrl: 'https://openrouter.ai/api/v1',
      generatorModel: 'm',
      criticModel: 'm',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const verdict = await provider.critique({
      brief: 'x',
      html: '<!DOCTYPE html>',
      screenshots: { desktop: Buffer.from('d'), mobile: Buffer.from('m') },
      axeViolations: [],
      iteration: 0,
    });
    expect(calls).toBe(2);
    expect(verdict).toMatchObject({ score: 7, summary: 'converted' });
  });

  it('reports a clean error on a truncated 200 body instead of a bare SyntaxError', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"choices":[{"mess', { status: 200 }));
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      baseUrl: 'https://openrouter.ai/api/v1',
      generatorModel: 'm',
      criticModel: 'm',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(provider.generateHtml({ brief: 'x', history: [], designSystem: null })).rejects.toThrow(
      /non-JSON body/,
    );
  });

  it('surfaces API errors with model context', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"error":"No endpoints found"}', { status: 404 }));
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      baseUrl: 'https://openrouter.ai/api/v1',
      generatorModel: 'bad/slug',
      criticModel: 'bad/slug',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(provider.generateHtml({ brief: 'x', history: [], designSystem: null })).rejects.toThrow(
      /bad\/slug/,
    );
  });
});

describe('extractCritiqueJson', () => {
  it('parses a bare JSON object', () => {
    expect(extractCritiqueJson('{"score":9,"accept":true,"issues":[],"summary":"ok"}')).toMatchObject({
      score: 9,
      accept: true,
    });
  });

  it('parses JSON wrapped in a code fence with prose around it', () => {
    const text = 'Here is my verdict:\n```json\n{"score":7,"accept":false,"issues":["x"],"summary":"meh"}\n```\nDone.';
    expect(extractCritiqueJson(text)).toMatchObject({ score: 7, issues: ['x'] });
  });

  it('throws on a reply without JSON', () => {
    expect(() => extractCritiqueJson('I think it looks great!')).toThrow(/no parseable JSON/);
  });
});
