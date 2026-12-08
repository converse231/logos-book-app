// One runnable check for lib/reader/gutenberg.ts: `node lib/reader/gutenberg.test.mjs`.
// Runs the parser on a real Gutenberg search response (fixtures/, "jane austen",
// saved 2026-12-08 with the inline thumbnails stripped).
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { parseFeed, freeBooksUrl, shortTitle } from './gutenberg.ts';

const xml = readFileSync(new URL('./fixtures/gutenberg-search.xml', import.meta.url), 'utf8');
const page = parseFeed(xml);

// Book entries only (the feed also carries "Authors" / "Subjects" links).
assert.equal(page.books.length, 25);
assert.ok(page.books.every((b) => Number.isInteger(b.id) && b.id > 0 && b.title));
assert.deepEqual(page.books[0], {
  id: 1342,
  title: 'Pride and Prejudice',
  author: 'Jane Austen',
  coverUrl: 'https://www.gutenberg.org/cache/epub/1342/pg1342.cover.medium.jpg',
});
assert.equal(new Set(page.books.map((b) => b.id)).size, page.books.length);
// Next page: absolute, entities decoded.
assert.equal(page.next, 'https://www.gutenberg.org/ebooks/search.opds/?query=jane+austen&start_index=26');

// Entities in titles, and a last page with no next link.
const one = parseFeed(`<feed><entry><id>https://www.gutenberg.org/ebooks/7.opds</id><title>Tom &amp; Jerry&#39;s Tale</title><content type="text">A. N. Other</content></entry></feed>`);
assert.equal(one.books[0].title, "Tom & Jerry's Tale");
assert.equal(one.next, null);

assert.equal(freeBooksUrl('  war and peace '), 'https://www.gutenberg.org/ebooks/search.opds/?query=war+and+peace');
assert.equal(freeBooksUrl(''), 'https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads');
assert.equal(shortTitle('Frankenstein; or, The modern Prometheus'), 'Frankenstein');
assert.equal(shortTitle('Moby Dick; Or, The Whale'), 'Moby Dick');
assert.equal(shortTitle('Pride and Prejudice'), 'Pride and Prejudice');

console.log('gutenberg: ok');
