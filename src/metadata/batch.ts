import { Book, strings, text, seriesMemberships } from "../books";
import { Candidate, isAudio, Provider } from "./catalog";
export interface CoverLookup {
  search(provider: Provider, query: string): Promise<Candidate[]>;
  details(candidate: Candidate): Promise<Candidate>;
  editions(
    candidate: Candidate,
  ): Promise<{ items: Candidate[]; next?: number }>;
}
export interface CoverProposal {
  candidate: Candidate;
  url: string;
  confidence: "Strong match" | "Needs review";
  reason: string;
}
export const hasCover = (book: Book): boolean =>
  book.properties.cover !== undefined &&
  book.properties.cover !== null &&
  book.properties.cover !== "";
const normalize = (value: string): string =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const title = (value: string): string =>
  normalize(value.replace(/\.(epub|pdf)$/i, ""));
function overlap(left: string, right: string): number {
  const a = new Set(title(left).split(" ").filter(Boolean)),
    b = new Set(title(right).split(" ").filter(Boolean));
  return (
    [...a].filter((word) => b.has(word)).length / Math.max(a.size, b.size, 1)
  );
}
const language = (value: unknown): string => {
  const v = String(value || "").toLowerCase();
  return (
    (
      { en: "eng", english: "eng", ru: "rus", russian: "rus" } as Record<
        string,
        string
      >
    )[v] || v
  );
};
export function compareCover(
  book: Book,
  candidate: Candidate,
): { eligible: boolean; strong: boolean; reason: string; score: number } {
  if (
    candidate.scope !== "edition" ||
    isAudio(candidate.format) ||
    !candidate.coverUrls.length
  )
    return {
      eligible: false,
      strong: false,
      reason: "A text edition with a catalog cover is required.",
      score: 0,
    };
  const expectedSeries = seriesMemberships(book.properties).filter(
    (s) => s.position !== undefined,
  );
  const actualSeries = seriesMemberships(candidate.fields);
  const normalizeSeries = (s: string) =>
    s.normalize("NFC").trim().toLowerCase();
  for (const expected of expectedSeries) {
    const actual = actualSeries.find(
      (s) => normalizeSeries(s.name) === normalizeSeries(expected.name),
    );
    if (actual?.position !== undefined && actual.position !== expected.position)
      return {
        eligible: false,
        strong: false,
        reason: "Different series volume.",
        score: 0,
      };
  }
  const expectedVolume = book.properties["position-in-series"],
    actualVolume = candidate.fields["position-in-series"];
  if (
    expectedVolume !== undefined &&
    actualVolume !== undefined &&
    String(expectedVolume) !== String(actualVolume)
  )
    return {
      eligible: false,
      strong: false,
      reason: "Different series volume.",
      score: 0,
    };
  if (
    book.properties.language &&
    candidate.language &&
    language(book.properties.language) !== language(candidate.language)
  )
    return {
      eligible: false,
      strong: false,
      reason: "Different edition language.",
      score: 0,
    };
  const score = overlap(book.title, candidate.title);
  if (score < 0.45)
    return {
      eligible: false,
      strong: false,
      reason: "Title does not match closely enough.",
      score,
    };
  const authorKey = (name: string) =>
    normalize(name).split(" ").sort().join(" ");
  if (
    book.author.length &&
    candidate.authors.length &&
    !book.author.some((author) =>
      candidate.authors.some((other) => authorKey(author) === authorKey(other)),
    )
  )
    return {
      eligible: false,
      strong: false,
      reason: "Different author.",
      score,
    };
  const exact = title(book.title) === title(candidate.title);
  const authors =
    book.author.length > 0 &&
    book.author.every((author) =>
      candidate.authors.some((other) => authorKey(author) === authorKey(other)),
    );
  const volumeKnown =
    expectedVolume === undefined
      ? actualVolume === undefined
      : actualVolume !== undefined;
  const languageKnown = !!book.properties.language && !!candidate.language;
  const editionFacts =
    ["publisher", "isbn"].every((key) => {
      const expected = book.properties[key];
      if (expected === undefined || expected === null || expected === "")
        return true;
      const actual = candidate.fields[key];
      return strings(expected).some((a) =>
        strings(actual).some((b) => normalize(a) === normalize(b)),
      );
    }) &&
    (!book.published || book.published === candidate.published);
  const strong =
    exact && authors && volumeKnown && languageKnown && editionFacts;
  return {
    eligible: true,
    strong,
    score,
    reason: strong
      ? "Title, author, language and known edition details agree."
      : !exact
        ? "Title is approximate. Confirm author, volume and edition."
        : !authors
          ? "Confirm the author and edition before applying."
          : "Edition language or volume is not fully known.",
  };
}
/** Read-only proposal. Every row still needs explicit selection; never choose a work thumbnail as an edition cover. */
export async function findCover(
  book: Book,
  client: CoverLookup,
  beforeRequest: () => Promise<void> = async () => {},
): Promise<CoverProposal | undefined> {
  if (hasCover(book)) return;
  const provider: Provider = /[а-яё]/i.test(book.title)
    ? "litres"
    : "openlibrary";
  const query = [
    book.title.replace(/\.(epub|pdf)$/i, "").replace(/_/g, " "),
    ...book.author,
  ]
    .join(" ")
    .trim()
    .slice(0, 240);
  await beforeRequest();
  const results = await client.search(provider, query);
  const ranked = results
    .filter((c) => !isAudio(c.format))
    .sort(
      (a, b) => overlap(book.title, b.title) - overlap(book.title, a.title),
    );
  const found: {
    candidate: Candidate;
    match: ReturnType<typeof compareCover>;
    additionalEditions: boolean;
  }[] = [];
  for (const hit of ranked.slice(0, 3)) {
    if (overlap(book.title, hit.title) < 0.45) continue;
    let candidates: Candidate[];
    let additionalEditions = false;
    if (hit.scope === "work") {
      await beforeRequest();
      const page = await client.editions(hit);
      candidates = page.items;
      additionalEditions = page.next !== undefined;
    } else {
      await beforeRequest();
      candidates = [await client.details(hit)];
    }
    const choices = candidates
      .map((candidate) => ({ candidate, match: compareCover(book, candidate) }))
      .filter((v) => v.match.eligible)
      .sort(
        (a, b) =>
          Number(b.match.strong) - Number(a.match.strong) ||
          b.match.score - a.match.score,
      );
    for (const choice of choices)
      if (
        !found.some(
          (other) =>
            other.candidate.provider === choice.candidate.provider &&
            other.candidate.id === choice.candidate.id,
        )
      )
        found.push({ ...choice, additionalEditions });
  }
  found.sort(
    (a, b) =>
      Number(b.match.strong) - Number(a.match.strong) ||
      b.match.score - a.match.score,
  );
  const best = found[0];
  if (!best) return;
  const ambiguous = found.length > 1 || best.additionalEditions;
  return {
    candidate: best.candidate,
    url: best.candidate.coverUrls[0],
    confidence:
      best.match.strong && !ambiguous ? "Strong match" : "Needs review",
    reason: ambiguous
      ? "Several editions match. This is a suggested edition; use Review to choose another."
      : best.match.reason,
  };
}
