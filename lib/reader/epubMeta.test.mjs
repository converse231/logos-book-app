// One runnable check for lib/reader/epubMeta.ts: `node lib/reader/epubMeta.test.mjs`
// (Node 22.18+ strips the types). Builds small EPUBs in memory and reads them back,
// because a wrong title or ISBN means the file lands on the wrong shelf book.
import assert from 'node:assert';
import { strToU8, zipSync } from 'fflate';
import { readEpubMeta, pickIsbn13, isbn10to13, sameBook, normTitle } from './epubMeta.ts';

const epub = (opf, extra = {}) =>
  zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'OPS/package.opf': strToU8(opf),
    'OPS/ch1.xhtml': strToU8('<html><body><p>x</p></body></html>'),
    ...extra,
  });

const opf = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title id="t">Crime &amp; Punishment</dc:title>
  <dc:creator id="c1">Fyodor Dostoyevsky</dc:creator>
  <dc:creator id="c2">Constance Garnett</dc:creator>
  <dc:identifier id="uid">urn:uuid:1234</dc:identifier>
  <dc:identifier>urn:isbn:0-14-044913-6</dc:identifier>
  <dc:language>en</dc:language></metadata><manifest/><spine/></package>`;

const m = readEpubMeta(epub(opf));
assert.equal(m.title, 'Crime & Punishment');
assert.deepEqual(m.authors, ['Fyodor Dostoyevsky', 'Constance Garnett']);
assert.equal(m.isbn13, '9780140449136'); // ISBN-10 converted, check digit recomputed
assert.equal(m.language, 'en');
assert.equal(m.drm, false);

// DRM files are flagged from the zip's file names alone.
assert.equal(readEpubMeta(epub(opf, { 'META-INF/rights.xml': strToU8('<rights/>') })).drm, true);
// Font obfuscation's encryption.xml is NOT DRM.
assert.equal(readEpubMeta(epub(opf, { 'META-INF/encryption.xml': strToU8('<e/>') })).drm, false);
// Not an EPUB at all.
assert.throws(() => readEpubMeta(zipSync({ 'a.txt': strToU8('hi') })), /NOT_EPUB/);

assert.equal(isbn10to13('0306406152'), '9780306406157');
assert.equal(pickIsbn13(['urn:uuid:x', '978-0-306-40615-7']), '9780306406157');
assert.equal(pickIsbn13(['urn:uuid:x']), null);

// Matching: ISBN wins; otherwise normalised title + an author surname.
assert.equal(normTitle('The Great Gatsby: A Novel'), 'great gatsby');
assert.ok(sameBook(m, { title: 'Crime and Punishment', authors: [], isbn13: '9780140449136' }));
assert.ok(sameBook({ title: 'Anna Karenina', authors: ['graf Leo Tolstoy'], isbn13: null }, { title: 'Anna Karenina', authors: ['Leo Tolstoy'] }));
assert.ok(!sameBook({ title: 'Anna Karenina', authors: ['Leo Tolstoy'], isbn13: null }, { title: 'Anna Karenina', authors: ['Someone Else'] }));
assert.ok(!sameBook({ title: 'Dracula', authors: [], isbn13: null }, { title: 'Frankenstein', authors: [] }));

console.log('epubMeta: ok');
