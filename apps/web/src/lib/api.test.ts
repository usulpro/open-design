import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GenerateEvent } from '@open-design/shared';
import { generate } from './api';

function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('generate SSE client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('parses pipeline events from an SSE stream, including split chunks', async () => {
    const frames = [
      'event: status\ndata: {"type":"status","message":"Generating design…"}\n\n',
      // A frame split across two network chunks must still parse.
      'event: critique\ndata: {"type":"critique","critique":{"score":9,"acce',
      'pt":true,"issues":[],"summary":"ok"}}\n\n',
      'event: done\ndata: {"type":"done","artifact":{"id":"rev-0001"},"message":{"role":"assistant"}}\n\n',
    ];
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(frames)));

    const events: GenerateEvent[] = [];
    await generate('proj1', 'a pricing page', (e) => events.push(e));

    expect(events.map((e) => e.type)).toEqual(['status', 'critique', 'done']);
    expect(events[1]).toMatchObject({ critique: { score: 9, accept: true } });
  });

  it('throws on a failed request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'prompt is required' }), { status: 400 })),
    );
    await expect(generate('proj1', '', () => {})).rejects.toThrow('prompt is required');
  });
});
