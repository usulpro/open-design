/**
 * Clarifying-question quiz (clone of Claude Design's `questions_v2` tool):
 * before the FIRST generation, the model may ask up to 3 questions instead of
 * designing blind. Specific briefs proceed immediately.
 */
export function buildClarifyPrompt(brief: string): string {
  return `A user asked for a design:

"${brief}"

If the brief is specific enough to design well (audience, purpose and rough content are inferable), reply with exactly: READY

Otherwise reply with ONLY a JSON array of 1-3 short clarifying questions whose answers would most improve the design, e.g.:
["Who is the primary audience?", "Light and airy, or dark and bold?"]

No other text in either case.`;
}

/** Parse the clarify reply: READY → null, else a JSON array of questions. */
export function parseClarifyResponse(text: string): string[] | null {
  if (/\bREADY\b/.test(text)) return null;
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || start > end) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    if (!Array.isArray(parsed)) return null;
    const questions = parsed.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 3);
    return questions.length ? questions : null;
  } catch {
    return null; // unparseable → don't block generation on a flaky quiz
  }
}
