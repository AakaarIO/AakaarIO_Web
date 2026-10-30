import type {
  Citation,
  DocChunk,
  IntelDocument,
  SearchHit,
} from "../types";

/**
 * Retrieval over the documents actually in the store.
 *
 * Search and Ask used to read fixed `mockSearchHits` / `cannedAnswers`
 * constants, so anything you uploaded was invisible to both — the ingest
 * pipeline produced chunks that nothing ever queried. This module is the
 * missing half: it ranks the real chunks, so upload -> search -> ask is one
 * loop.
 *
 * The ranking is lexical (BM25-ish TF·IDF with coverage and field boosts)
 * rather than vector similarity. Embeddings need a model and a backend; the
 * scoring here is honest about being keyword-based and runs entirely client
 * side, which is what Phase 1 can support.
 */

/** Words too common to carry signal in a document set this small. */
const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "but", "if", "then", "than", "that", "this",
  "these", "those", "is", "are", "was", "were", "be", "been", "being", "to",
  "of", "in", "on", "at", "by", "for", "with", "from", "as", "it", "its",
  "we", "our", "you", "your", "they", "their", "he", "she", "what", "which",
  "who", "whom", "how", "when", "where", "why", "do", "does", "did", "can",
  "could", "should", "would", "will", "shall", "may", "might", "must", "have",
  "has", "had", "not", "no", "any", "all", "there", "about", "into", "over",
  "under", "me", "my", "i",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
}

/** Cheap stem so "payments"/"payment" and "terminates"/"terminate" agree. */
function stem(token: string): string {
  return token
    .replace(/(ing|edly|edness)$/, "")
    .replace(/(ies)$/, "y")
    .replace(/(es|s)$/, "")
    .replace(/(ed)$/, "");
}

function stemAll(tokens: string[]): string[] {
  return tokens.map(stem).filter(Boolean);
}

/**
 * Inverse document frequency across chunks. A term appearing in every chunk
 * ("agreement" in a folder of contracts) should not decide the ranking.
 */
function buildIdf(chunks: DocChunk[]): Map<string, number> {
  const seen = new Map<string, number>();
  for (const chunk of chunks) {
    for (const token of new Set(stemAll(tokenize(chunk.text)))) {
      seen.set(token, (seen.get(token) ?? 0) + 1);
    }
  }
  const total = Math.max(1, chunks.length);
  const idf = new Map<string, number>();
  for (const [token, count] of seen) {
    idf.set(token, Math.log(1 + total / (1 + count)));
  }
  return idf;
}

export interface RetrievedChunk {
  chunk: DocChunk;
  document: IntelDocument;
  score: number;
  /** Query terms that actually appeared, for highlighting. */
  matched: string[];
}

/**
 * Rank chunks against a query.
 *
 * Only `indexed` documents are searchable: a document still scanning or one
 * that was quarantined must not surface answers, which is the whole point of
 * having a pipeline status.
 */
export function retrieve(
  query: string,
  documents: IntelDocument[],
  chunksByDoc: Record<string, DocChunk[]>,
  limit = 8,
): RetrievedChunk[] {
  const queryTokens = stemAll(tokenize(query));
  if (queryTokens.length === 0) return [];

  const searchable = documents.filter((doc) => doc.status === "indexed");
  const byId = new Map(searchable.map((doc) => [doc.id, doc]));

  // Child chunks are the retrieval unit: parents are too coarse to cite.
  const pool: DocChunk[] = [];
  for (const doc of searchable) {
    for (const chunk of chunksByDoc[doc.id] ?? []) {
      if (chunk.level === "child") pool.push(chunk);
    }
  }
  if (pool.length === 0) return [];

  const idf = buildIdf(pool);
  const unique = [...new Set(queryTokens)];

  const scored = pool.map((chunk) => {
    const body = stemAll(tokenize(chunk.text));
    const counts = new Map<string, number>();
    for (const token of body) counts.set(token, (counts.get(token) ?? 0) + 1);

    // Title and section path are strong signals: a query naming the document
    // should rank that document even if the body wording differs.
    const doc = byId.get(chunk.documentId);
    const context = stemAll(
      tokenize(`${doc?.name ?? ""} ${chunk.sectionPath} ${doc?.tags.join(" ") ?? ""}`),
    );
    const contextSet = new Set(context);

    let score = 0;
    const matched: string[] = [];
    for (const token of unique) {
      const tf = counts.get(token) ?? 0;
      const inContext = contextSet.has(token);
      if (!tf && !inContext) continue;
      matched.push(token);
      const weight = idf.get(token) ?? 1;
      // Saturating TF: the tenth occurrence should not count like the first.
      const saturated = tf > 0 ? tf / (tf + 1.2) : 0;
      score += weight * (saturated + (inContext ? 0.45 : 0));
    }
    if (!matched.length) return null;

    // Reward covering more of the question over hammering one term.
    const coverage = matched.length / unique.length;
    return {
      chunk,
      document: byId.get(chunk.documentId)!,
      score: score * (0.45 + 0.55 * coverage),
      matched,
    } satisfies RetrievedChunk;
  });

  return scored
    .filter((hit): hit is RetrievedChunk => hit !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Pull the window around the first match so the snippet shows the hit. */
export function buildSnippet(text: string, matched: string[], width = 240) {
  const haystack = text.toLowerCase();
  let at = -1;
  for (const token of matched) {
    const found = haystack.indexOf(token);
    if (found !== -1 && (at === -1 || found < at)) at = found;
  }
  if (at === -1) {
    return text.length > width ? `${text.slice(0, width).trimEnd()}…` : text;
  }
  const start = Math.max(0, at - Math.floor(width / 3));
  const end = Math.min(text.length, start + width);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** Retrieval results shaped for the search results list. */
export function toSearchHits(results: RetrievedChunk[]): SearchHit[] {
  const top = results[0]?.score ?? 1;
  return results.map(({ chunk, document, score, matched }) => ({
    id: chunk.id,
    documentId: document.id,
    documentName: document.name,
    docType: document.docType,
    page: chunk.page,
    sectionPath: chunk.sectionPath,
    snippet: buildSnippet(chunk.text, matched),
    // Normalised against the best hit so the bar reads as relative confidence.
    score: top > 0 ? Math.min(1, score / top) : 0,
  }));
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

/**
 * Compose an answer from retrieved text.
 *
 * Extractive on purpose: every sentence returned is lifted verbatim from a
 * chunk and carries a citation, so the hub cannot state something the
 * documents do not. Generating prose would need a model, and inventing one
 * here would produce confident text with nothing behind it.
 */
export function answerFromChunks(
  question: string,
  results: RetrievedChunk[],
): { content: string; citations: Citation[] } {
  if (results.length === 0) {
    return {
      content:
        "I could not find that in your indexed documents. Try different wording, or upload the document that covers it — I only answer from what is in the knowledge base.",
      citations: [],
    };
  }

  const queryTokens = new Set(stemAll(tokenize(question)));
  const citations: Citation[] = [];
  const lines: string[] = [];

  // One passage per document, best first, so the answer spans sources rather
  // than quoting the same contract four times.
  const seenDocs = new Set<string>();
  for (const result of results) {
    if (seenDocs.has(result.document.id)) continue;
    seenDocs.add(result.document.id);

    const sentences = splitSentences(result.chunk.text);
    const ranked = sentences
      .map((sentence, at) => {
        const tokens = new Set(stemAll(tokenize(sentence)));
        let overlap = 0;
        for (const token of queryTokens) if (tokens.has(token)) overlap += 1;
        return { sentence, at, overlap };
      })
      // Tie-break on length: a heading matches the same terms as the clause
      // beneath it, and without this it wins simply by coming first.
      .sort((a, b) => b.overlap - a.overlap || b.sentence.length - a.sentence.length);

    const best = ranked[0];
    // A heading such as "Section 3 - Core Collaboration Hours." is often the
    // densest match while saying nothing: it names the topic the NEXT sentence
    // answers. When the winner is that short, carry its neighbour along.
    const carry =
      best && best.sentence.length < 80 ? sentences[best.at + 1] : undefined;
    const quote = (
      best?.overlap
        ? [best.sentence, carry].filter(Boolean).join(" ")
        : result.chunk.text
    ).slice(0, 320);
    const index = citations.length + 1;
    citations.push({
      index,
      documentId: result.document.id,
      documentName: result.document.name,
      page: result.chunk.page,
      quote,
    });
    lines.push(`${quote} [${index}]`);

    if (citations.length >= 3) break;
  }

  const sources = citations.length === 1 ? "source" : "sources";
  return {
    content: `Here is what your documents say, drawn from ${citations.length} ${sources}:\n\n${lines
      .map((line, i) => `${i + 1}. ${line}`)
      .join("\n\n")}`,
    citations,
  };
}
