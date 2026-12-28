const RESCUE_PUNCTUATION = /["'“”‘’「」『』【】《》()（）[\]{}<>，,。.、；;：:！!？?]/g;

/**
 * When a search returns nothing, offer clickable, shorter alternatives based on
 * the same query instead of leaving the user at a dead end.
 */
export function getSearchRescueSuggestions(query: string, limit = 3): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const candidates: string[] = [];
  const cleaned = trimmed.replace(RESCUE_PUNCTUATION, " ").replace(/\s+/g, " ").trim();
  if (cleaned && cleaned !== trimmed) candidates.push(cleaned);

  const tokens = cleaned.split(" ").filter(Boolean);
  if (tokens.length > 1) {
    const longest = [...tokens].sort((a, b) => b.length - a.length)[0];
    if (longest && longest !== trimmed) candidates.push(longest);
    if (tokens[0] && tokens[0] !== trimmed) candidates.push(tokens[0]);
  }

  if (trimmed.length > 4) {
    const shortened = trimmed.slice(0, Math.max(2, Math.ceil(trimmed.length / 2)));
    candidates.push(shortened);
  }

  return Array.from(new Set(candidates.filter((c) => c.length > 0 && c !== trimmed))).slice(0, limit);
}
