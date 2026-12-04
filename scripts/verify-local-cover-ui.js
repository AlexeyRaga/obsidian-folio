// Run as an async function body with the native Obsidian app. Writes use an in-memory adapter.
const plugin = app.plugins.plugins.jacket;
const NativeFile = app.vault.getMarkdownFiles()[0].constructor;
const imageFile = app.vault
  .getFiles()
  .find(
    (file) =>
      /^Books\/Covers\/folio-/.test(file.path) &&
      /\.jpg$/i.test(file.path) &&
      file.stat.size < 4 * 1024 * 1024,
  );
if (!imageFile)
  throw new Error(
    "A catalog JPEG is required for this optional native fixture",
  );
const imageBytes = await app.vault.readBinary(imageFile);
const makeFile = (path) =>
  Object.assign(Object.create(NativeFile.prototype), {
    path,
    name: path.split("/").pop(),
    stat: { size: 1 },
  });
const props = {
  type: "book",
  title: "Synthetic local cover QA",
  status: "Paused",
  rating: 4.5,
  custom: "keep",
  "remarkable-uuid": "synthetic-source",
  "openlibrary-edition-id": "OL1M",
  cover: "[[old.jpg]]",
  "cover-source": "openlibrary",
  "cover-url": "https://example.test/old.jpg",
  "cover-edition": "OL2M",
};
const note = makeFile("Synthetic/Local cover QA.md");
const book = { path: note.path, title: props.title, properties: props };
const files = new Map([
  [note.path, note],
  ["Books", {}],
  ["Books/Covers", {}],
  [imageFile.path, imageFile],
]);
const bytes = new Map([[imageFile.path, imageBytes]]);
let writes = 0;
const fakeApp = {
  vault: {
    getAbstractFileByPath: (path) => files.get(path),
    readBinary: async (file) => bytes.get(file.path),
    createFolder: async (path) => files.set(path, {}),
    createBinary: async (path, data) => {
      if (files.has(path)) throw new Error("Unexpected overwrite");
      const file = makeFile(path);
      files.set(path, file);
      bytes.set(path, data);
      writes++;
      return file;
    },
  },
  fileManager: {
    processFrontMatter: async (file, fn) => {
      if (file !== note) throw new Error("Unexpected note");
      fn(props);
      writes++;
    },
  },
};
const open = () => {
  plugin.chooseLocalCover(book);
  const modal = [...plugin.localCoverDialogs].at(-1);
  modal.repository = new modal.repository.constructor(fakeApp);
  return modal;
};
const ready = async (modal) => {
  for (let i = 0; i < 80 && !modal.selection; i++)
    await new Promise((resolve) => setTimeout(resolve, 25));
  if (!modal.selection) throw new Error("Image preview did not load");
};
const results = {};
let modal;
try {
  modal = open();
  results.controls = ["Choose from vault", "Upload image", "Save cover"].every(
    (label) =>
      [...modal.contentEl.querySelectorAll("button")].some(
        (button) => button.textContent === label,
      ),
  );
  results.disabledBeforeChoice =
    modal.contentEl.querySelector(".mod-cta").disabled;
  await modal.chooseUpload(
    new File([imageBytes], "synthetic-cover.jpg", { type: "image/jpeg" }),
  );
  await ready(modal);
  results.decodedPreview =
    modal.contentEl.querySelector(".jacket-local-cover-preview img")
      .naturalWidth > 0;
  results.enabledAfterPreview =
    !modal.contentEl.querySelector(".mod-cta").disabled;
  await modal.save();
  results.uploadSaved =
    /^\[\[Books\/Covers\/folio-local-[a-f0-9]{64}\.jpg\]\]$/.test(props.cover);
  results.preserved =
    props.status === "Paused" &&
    props.rating === 4.5 &&
    props.custom === "keep" &&
    props["openlibrary-edition-id"] === "OL1M";
  results.localAttribution =
    props["cover-source"] === "local" &&
    !("cover-url" in props) &&
    !("cover-edition" in props);
  modal = open();
  await modal.chooseVault(imageFile);
  await ready(modal);
  await modal.save();
  results.vaultImageLinked = props.cover === "[[" + imageFile.path + "]]";
  results.onlyOneImageCreated =
    [...files.keys()].filter((path) =>
      path.startsWith("Books/Covers/folio-local-"),
    ).length === 1;
  results.onlyInMemoryWrites = writes === 3;
  return results;
} finally {
  modal?.close();
}
