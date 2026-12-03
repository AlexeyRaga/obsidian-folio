import { App, TFile } from "obsidian";
import {
  Book,
  Properties,
  SeriesMembership,
  seriesMemberships,
  volumeNumber,
} from "../books";
import { object, same } from "./catalog";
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
  async save(entries: readonly SeriesMembership[]): Promise<void> {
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
