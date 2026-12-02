/** Explicit public-catalog asset preparation for visual QA, never a live vault. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
const root = "/tmp/Folio-Test-Vault";
const path = `${root}/Visual`;
await mkdir(`${path}/Library`, { recursive: true });
await mkdir(`${path}/Covers`, { recursive: true });
const titles = [
  "Dune",
  "Frankenstein",
  "The Hobbit",
  "The Great Gatsby",
  "The Left Hand of Darkness",
  "The Dispossessed",
  "Pride and Prejudice",
  "Nineteen Eighty-Four",
  "Jane Eyre",
  "Dracula",
  "The Picture of Dorian Gray",
  "The Brothers Karamazov",
];
const output = [];
for (const [i, title] of titles.entries()) {
  const url = new URL("https://openlibrary.org/search.json");
  url.search = new URLSearchParams({
    title,
    limit: "1",
    lang: "en",
    fields:
      "key,title,author_name,first_publish_year,editions,editions.key,editions.title,editions.cover_i",
  }).toString();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("Catalog HTTP " + response.status);
    const { docs } = await response.json();
    const work = docs?.[0];
    const edition = work?.editions?.docs?.[0];
    const cover = edition?.cover_i;
    if (!cover) throw new Error("No verified edition cover");
    const imageURL = `https://covers.openlibrary.org/b/id/${cover}-L.jpg?default=false`;
    const image = await fetch(imageURL, { signal: AbortSignal.timeout(20000) });
    if (!image.ok) throw new Error("Cover HTTP " + image.status);
    const bytes = new Uint8Array(await image.arrayBuffer());
    if (bytes.length > 4 * 1024 * 1024 || bytes[0] !== 255 || bytes[1] !== 216)
      throw new Error("Unsupported image");
    const coverPath = `Visual/Covers/${cover}.jpg`;
    await writeFile(`${root}/${coverPath}`, bytes);
    const row = {
      title: edition.title ?? work.title,
      author: work.author_name ?? [],
      workId: work.key,
      editionId: edition.key,
      firstYear: work.first_publish_year,
      coverId: cover,
      source: imageURL,
    };
    output.push(row);
    const props = {
      type: "book",
      title: row.title,
      author: row.author,
      "original-published-year": row.firstYear,
      status: ["Reading", "To read", "Finished", "Paused"][i % 4],
      rating: [4.5, 5, 4, 3.5, 4.5, 5][i % 6],
      liked: i % 4 === 0,
      // Manual QA labels; not claims returned by the provider.
      genre: [
        ["Science fiction"],
        ["Gothic fiction"],
        ["Fantasy"],
        ["Fiction"],
        ["Science fiction"],
        ["Science fiction"],
        ["Classics"],
        ["Dystopian fiction"],
        ["Classics"],
        ["Gothic fiction"],
        ["Classics"],
        ["Classics"],
      ][i],
      lists: i % 3 === 0 ? ["Favorites"] : ["Collected editions"],
      cover: `[[${coverPath}]]`,
      "metadata-scope": "original work",
      "metadata-url": `https://openlibrary.org${work.key}`,
      "cover-edition": row.editionId,
    };
    const yaml = Object.entries(props)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
      .join("\n");
    await writeFile(
      `${path}/Library/${String(i + 1).padStart(2, "0")}.md`,
      `---\n${yaml}\n---\n\n## Personal notes\n\nA visual test note for **${row.title}**. This is invented commentary, not an imported quotation.\n\n- A passage to come back to.\n- Connections with [[Pride and Prejudice]].\n`,
    );
    console.log("Prepared catalog cover: " + row.title);
  } catch (e) {
    console.log(`Skipped ${title}: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 1000));
}
await writeFile(
  "tests/fixtures/visual-books.json",
  JSON.stringify(output, null, 2) + "\n",
);
console.log(`${output.length} public-book visual fixtures at ${path}`);
