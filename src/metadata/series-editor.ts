import { App, TFile } from "obsidian";
import {
  Book,
  Properties,
  SeriesMembership,
  seriesMemberships,
  volumeNumber,
  readBook,
} from "../books";
import { Candidate, object, same } from "./catalog";
import { SeriesTarget, libraryMatches, bookInSeries } from "./series-catalog";
import { assertBookIdentity } from "./identity";

export function validateSeries(
  entries: readonly SeriesMembership[],
): SeriesMembership[] {
  if (entries.length > 100)
    throw new Error("A book can have at most 100 series.");
  const names = new Set<string>();
  return entries.map((entry) => {
    const name = entry.name.trim();
    if (!name || name.length > 300)
      throw new Error("Enter a series name (up to 300 characters).");
    const key = name.normalize("NFC").toLowerCase();
    if (names.has(key)) throw new Error("Each series can appear only once.");
    names.add(key);
    if (
      entry.position !== undefined &&
      volumeNumber(entry.position) === undefined
    )
      throw new Error("Book number must be a nonnegative number, or empty.");
    return {
      name,
      ...(entry.position !== undefined ? { position: entry.position } : {}),
    };
  });
}
/** Captures the exact local file and series state when the editor opens. */
export class SeriesEdit {
  private file: TFile;
  private snapshot: Properties;
  constructor(
    private app: App,
    book: Book,
  ) {
    const file = app.vault.getAbstractFileByPath(book.path);
    if (!(file instanceof TFile)) throw new Error("Book note not found.");
    this.file = file;
    this.snapshot = structuredClone(book.properties);
  }
  async addFromCatalog(
    candidate: Candidate,
    target: SeriesTarget,
  ): Promise<void> {
    const book = readBook(this.file.path, this.snapshot)!;
    if (!libraryMatches(candidate, [book]).length)
      throw Error("Catalog identity does not match this book.");
    if (bookInSeries(book, target)) return;
    const membership = seriesMemberships(candidate.fields).find(
      (s) => s.name === target.name,
    );
    const proof = Array.isArray(candidate.fields["metadata-series-identities"])
      ? candidate.fields["metadata-series-identities"]
          .map(object)
          .find(
            (s) =>
              s.provider === target.provider &&
              s.id === target.id &&
              s.name === target.name,
          )
      : undefined;
    if (target.provider === "litres" && (!target.id || !proof || !membership))
      throw Error("Catalog series membership is not confirmed.");
    await this.saveWithIdentity(
      [
        ...seriesMemberships(this.snapshot),
        membership ?? { name: target.name },
      ],
      proof,
    );
  }
  async save(entries: readonly SeriesMembership[]): Promise<void> {
    await this.saveWithIdentity(entries);
  }
  private async saveWithIdentity(
    entries: readonly SeriesMembership[],
    addedIdentity?: Properties,
  ): Promise<void> {
    const next = validateSeries(entries);
    if (this.app.vault.getAbstractFileByPath(this.file.path) !== this.file)
      throw new Error("Book note changed. Reopen the editor.");
    await this.app.fileManager.processFrontMatter(this.file, (current) => {
      if (this.app.vault.getAbstractFileByPath(this.file.path) !== this.file)
        throw new Error("Book note changed. Reopen the editor.");
      assertBookIdentity(current, this.snapshot);
      if (
        !same(current.series, this.snapshot.series) ||
        !same(
          current["position-in-series"],
          this.snapshot["position-in-series"],
        ) ||
        !same(
          object(current["metadata-field-sources"]).series,
          object(this.snapshot["metadata-field-sources"]).series,
        )
      )
        throw new Error("Series changed. Reopen the editor before saving.");
      const sources = { ...object(current["metadata-field-sources"]) };
      const previous = object(sources.series);
      const oldNames = new Set(
        seriesMemberships(this.snapshot).map((s) => s.name),
      );
      const identities = Array.isArray(previous.identities)
        ? previous.identities.filter((raw) => {
            const identity = object(raw);
            return (
              typeof identity.name === "string" &&
              oldNames.has(identity.name) &&
              next.some((s) => s.name === identity.name)
            );
          })
        : [];
      if (addedIdentity) identities.push(addedIdentity);
      current.series = next;
      delete current["position-in-series"];
      sources.series = {
        provider: "manual",
        ...(identities.length ? { identities } : {}),
      };
      current["metadata-field-sources"] = sources;
    });
  }
}
