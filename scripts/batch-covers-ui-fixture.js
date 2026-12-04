// Synthetic native UI fixture. The repository adapter below never writes to any vault.
const plugin = app.plugins.plugins.jacket;
plugin.batchCovers();
const ModalClass = plugin.coverBatch.constructor;
plugin.coverBatch.close();
const properties = [
  {
    type: "book",
    title: "Dune",
    author: ["Frank Herbert"],
    language: "eng",
    status: "Paused",
    rating: 4.5,
    custom: "keep",
    "openlibrary-edition-id": "OL77M",
    "remarkable-progress": 42,
  },
  {
    type: "book",
    title: "Dune",
    author: [],
    language: "eng",
    status: "Finished",
  },
  { type: "book", title: "Already covered", cover: "[[manual.jpg]]" },
];
const books = properties.map((properties, i) => ({
  path: `Synthetic/Library/QA ${i}.md`,
  title: properties.title,
  author: properties.author || [],
  genre: [],
  lists: [],
  liked: false,
  properties,
}));
const candidate = {
  provider: "openlibrary",
  id: "OL7500941M",
  url: "https://openlibrary.org/books/OL7500941M",
  title: "Dune",
  authors: ["Frank Herbert"],
  scope: "edition",
  language: "eng",
  format: "Paperback",
  coverUrls: ["https://covers.openlibrary.org/b/id/9705237-L.jpg"],
  fields: { title: "Dune", author: ["Frank Herbert"], language: "eng" },
};
const raw = require("fs").readFileSync(
  "/tmp/Folio-Test-Vault/Visual/Covers/9705237.jpg",
);
const image = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const client = {
  search: async () => [candidate],
  details: async (c) => ({ ...candidate, id: c.id }),
  editions: async () => ({ items: [] }),
  cover: async () => ({ data: image, ext: "jpg" }),
};
const File = app.vault.getMarkdownFiles()[0].constructor;
const files = new Map();
const values = new Map();
let writes = 0;
for (const book of books) {
  const file = Object.create(File.prototype);
  file.path = book.path;
  files.set(file.path, file);
  values.set(file.path, book.properties);
}
const bodies = books.map(() => "Synthetic personal note [[link]].");
const fakeApp = {
  vault: {
    getAbstractFileByPath: (path) => files.get(path) || null,
    createFolder: async (path) => {
      files.set(path, { path });
    },
    createBinary: async (path, data) => {
      const file = Object.create(File.prototype);
      file.path = path;
      files.set(path, file);
      writes++;
      return file;
    },
    getMarkdownFiles: () => books.map((b) => files.get(b.path)),
  },
  metadataCache: {
    getFileCache: (file) => ({ frontmatter: values.get(file.path) }),
  },
  fileManager: {
    processFrontMatter: async (file, fn) => {
      fn(values.get(file.path));
      writes++;
    },
  },
};
const repository = new plugin.metadata.constructor(
  fakeApp,
  client,
  () => "Synthetic/Library",
);
const modal = new ModalClass(
  app,
  books,
  client,
  repository,
  () => books,
  () => {},
  () => {},
);
modal.open();
await modal.search();
await new Promise((resolve) => setTimeout(resolve, 30));
const root = modal.contentEl;
const results = {
  queueContainsCurrentLibrary:
    root.querySelectorAll(".jacket-batch-row").length === 3,
  proposals: modal.rows.slice(0, 2).every((row) => !!row.proposal),
  nonePreselected: modal.rows.every((row) => !row.selected),
  strongAndReview:
    modal.rows[0].proposal.confidence === "Strong match" &&
    modal.rows[1].proposal.confidence === "Needs review",
  realImages: root.querySelectorAll(".jacket-batch-poster img").length === 2,
  strongSavedAutomatically:
    modal.rows[0].state === "Applied" && !!properties[0].cover,
  uncertainNotApplied: !properties[1].cover,
};
globalThis.jacketBatchCoverQA = {
  modal,
  results,
  runApply: async () => {
    modal.close();
    modal.open();
    results.savedAfterClose =
      modal.rows[0].state === "Applied" && !!properties[0].cover;
    results.coverApplied =
      typeof properties[0].cover === "string" &&
      properties[0].cover.startsWith("[[Books/Covers/folio-");
    results.manualDataPreserved =
      properties[0].status === "Paused" &&
      properties[0].rating === 4.5 &&
      properties[0].custom === "keep" &&
      properties[0]["remarkable-progress"] === 42 &&
      bodies[0] === "Synthetic personal note [[link]].";
    results.coverOnlyKeepsEdition =
      properties[0]["openlibrary-edition-id"] === "OL77M" &&
      properties[0]["cover-edition"] === "OL77M";
    properties[1].cover = "[[concurrent-manual.jpg]]";
    modal.rows[1].selected = true;
    await modal.apply();
    results.concurrentCoverPreserved =
      properties[1].cover === "[[concurrent-manual.jpg]]" &&
      modal.rows[1].state.startsWith("Apply failed");
    return results;
  },
};
return results;
