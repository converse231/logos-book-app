import { File, Paths } from 'expo-file-system';
import { headBytes } from './ebooks';

// The free classics shelf: public-domain books from Project Gutenberg, which
// serves EPUBs directly and runs an official OPDS catalogue for reading apps.
//
// A fixed list, not a live catalogue, on purpose:
//  - Standard Ebooks (the first choice) only opens its "15 newest" feed to the
//    public; the full catalogue is for paying patrons, and each download sits
//    behind an interstitial page with a signed one-time token. Scraping that
//    token would be working around them, so we don't.
//  - Gutendex (a third-party Gutenberg API) was down (503) on the day this was
//    written. The shelf should not depend on it.
// Every id below was checked against gutenberg.org/ebooks/<id>.opds on
// 2026-12-08. Downloads are one book at a time, started by the reader.

export interface Classic {
  id: number;
  title: string;
  author: string;
}

export const CLASSICS: Classic[] = [
  { id: 1342, title: 'Pride and Prejudice', author: 'Jane Austen' },
  { id: 84, title: 'Frankenstein', author: 'Mary Shelley' },
  { id: 2701, title: 'Moby Dick', author: 'Herman Melville' },
  { id: 64317, title: 'The Great Gatsby', author: 'F. Scott Fitzgerald' },
  { id: 1661, title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle' },
  { id: 345, title: 'Dracula', author: 'Bram Stoker' },
  { id: 1260, title: 'Jane Eyre', author: 'Charlotte Brontë' },
  { id: 768, title: 'Wuthering Heights', author: 'Emily Brontë' },
  { id: 174, title: 'The Picture of Dorian Gray', author: 'Oscar Wilde' },
  { id: 2554, title: 'Crime and Punishment', author: 'Fyodor Dostoyevsky' },
  { id: 1399, title: 'Anna Karenina', author: 'Leo Tolstoy' },
  { id: 1400, title: 'Great Expectations', author: 'Charles Dickens' },
  { id: 98, title: 'A Tale of Two Cities', author: 'Charles Dickens' },
  { id: 46, title: 'A Christmas Carol', author: 'Charles Dickens' },
  { id: 11, title: "Alice's Adventures in Wonderland", author: 'Lewis Carroll' },
  { id: 514, title: 'Little Women', author: 'Louisa May Alcott' },
  { id: 76, title: 'Adventures of Huckleberry Finn', author: 'Mark Twain' },
  { id: 120, title: 'Treasure Island', author: 'Robert Louis Stevenson' },
  { id: 35, title: 'The Time Machine', author: 'H. G. Wells' },
  { id: 215, title: 'The Call of the Wild', author: 'Jack London' },
  { id: 5200, title: 'Metamorphosis', author: 'Franz Kafka' },
  { id: 1727, title: 'The Odyssey', author: 'Homer' },
];

export const classicCover = (id: number) => `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`;

/**
 * Downloads a classic into the cache, ready for attachEbook. The illustrated
 * EPUB first; Gutenberg's cache answers "503 Response object too large" for
 * some of those, so the text-only file is the fallback.
 */
export async function downloadClassic(id: number): Promise<File> {
  const urls = [
    `https://www.gutenberg.org/ebooks/${id}.epub3.images`,
    `https://www.gutenberg.org/ebooks/${id}.epub.noimages`,
  ];
  let lastError: unknown = null;
  for (const url of urls) {
    const dest = new File(Paths.cache, `classic-${id}-${Date.now()}.epub`);
    try {
      const file = await File.downloadFileAsync(url, dest);
      // An error page arrives as a small HTML file with a 200 from the redirect
      // chain, so check it is really a zip (EPUBs start with "PK").
      const head = headBytes(file, 2); // not the whole 10–30 MB file
      if (head[0] === 0x50 && head[1] === 0x4b) return file;
      file.delete();
    } catch (e) {
      lastError = e;
      if (dest.exists) dest.delete();
    }
  }
  throw lastError ?? new Error('DOWNLOAD_FAILED');
}
