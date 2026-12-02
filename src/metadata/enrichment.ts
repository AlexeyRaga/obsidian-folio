import { Book, Properties, text } from "../books";
import { managedTitle } from "../book-names";
import { Candidate, Change, object, previewMetadata } from "./catalog";

/** A saved bibliographic identity takes precedence over a potentially different cover edition. */
export function savedEdition(book: Book): Candidate | undefined {
  const p = book.properties;
  const ids = [
    ["litres", text(p["litres-edition-id"])],
    ["openlibrary", text(p["openlibrary-edition-id"])],
  ].filter((entry) => !!entry[1]);
  let provider: string | undefined,
    id: string | undefined,
    url: string | undefined;
  if (ids.length) {
    const chosen =
      ids.length === 1
        ? ids[0]
        : ids.find(([source]) => source === p["metadata-provider"]);
    if (!chosen) return;
    [provider, id] = chosen;
    url = text(p["metadata-url"]);
    if (provider === "litres" && !url) {
      const sources = object(p["metadata-field-sources"]);
      for (const v of Object.values(sources)) {
        const source = object(v);
        if (
          source.provider === provider &&
          text(source.id) === id &&
          source.scope === "edition"
        ) {
          url = text(source.url);
          break;
        }
      }
    }
  } else {
    const source = object(object(p["metadata-field-sources"]).cover);
    if (
      source.scope !== "edition" ||
      source.provider !== p["cover-source"] ||
      text(source.id) !== text(p["cover-edition"])
    )
      return;
    provider = text(source.provider);
    id = text(source.id);
    url = text(source.url);
  }
  if (provider === "openlibrary" && id && /^OL\d+M$/.test(id))
    url = `https://openlibrary.org/books/${id}`;
  else if (
    provider !== "litres" ||
    !id ||
    !/^\d+$/.test(id) ||
    !url ||
    !new RegExp(
      `^https://www\\.litres\\.ru/book/[a-z0-9-]+/[a-z0-9-]+-${id}/$`,
    ).test(url)
  )
    return;
  return {
    provider: provider as Candidate["provider"],
    id,
    url: url!,
    scope: "edition",
    title: book.title,
    authors: [],
    coverUrls: [],
    fields: {},
  };
}
export function enrichmentChanges(
  snapshot: Properties,
  candidate: Candidate,
): Change[] {
  return previewMetadata(snapshot, candidate).map((change) =>
    change.key === "title" && managedTitle(snapshot)
      ? { ...change, selected: true }
      : change,
  );
}

export function catalogLinks(p: Properties): { url: string; label: string }[] {
  const links: { url: string; label: string }[] = [];
  const add = (value: unknown, prefix = "View on ") => {
    if (typeof value !== "string" || links.some((link) => link.url === value))
      return;
    const provider =
      /^https:\/\/www\.litres\.ru\/book\/[a-z0-9-]+\/[a-z0-9-]+-\d+\/$/.test(
        value,
      )
        ? "Litres"
        : /^https:\/\/openlibrary\.org\/(?:books\/OL\d+M|works\/OL\d+W)$/.test(
              value,
            )
          ? "Open Library"
          : undefined;
    if (provider) links.push({ url: value, label: prefix + provider });
  };
  add(p["metadata-url"]);
  const sources = object(p["metadata-field-sources"]);
  add(object(sources.description).url, "Description on ");
  add(object(sources.cover).url, links.length ? "Cover on " : "View on ");
  return links;
}
