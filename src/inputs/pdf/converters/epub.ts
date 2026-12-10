import JSZip from 'jszip';
import { splitChapters } from '../chapters';
import { renderPage } from '../pdf';
import { escapeXml, uuid } from '../../../lib/util';
import type { Figure } from '../pdf';
import { blocksToXhtml, READING_CSS } from './markup';
import type { ConvertContext, ConvertResult } from './types';

interface Item {
  id: string;
  href: string;
  mediaType: string;
  properties?: string;
}

interface NavEntry {
  title: string;
  href: string;
}

const xhtml = (lang: string, title: string, body: string, extraHead = '') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">
<head>
<meta charset="UTF-8"/>
<title>${escapeXml(title)}</title>
<link rel="stylesheet" type="text/css" href="style.css"/>${extraHead}
</head>
<body>
${body}
</body>
</html>`;

export async function toEpub(ctx: ConvertContext): Promise<ConvertResult> {
  const { pdf, options } = ctx;
  const id = `urn:uuid:${uuid()}`;
  const zip = new JSZip();
  // The mimetype entry must come first and be stored uncompressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
  );

  const oebps = zip.folder('OEBPS')!;
  const items: Item[] = [{ id: 'css', href: 'style.css', mediaType: 'text/css' }];
  const spine: string[] = [];
  const nav: NavEntry[] = [];
  let lang = 'en';
  let fixedLayout = false;
  let coverHref: string | null = null;

  oebps.file('style.css', READING_CSS);

  if (options.epubMode === 'images') {
    fixedLayout = true;
    for (let n = 1; n <= pdf.numPages; n++) {
      const img = await renderPage(pdf, n, { maxWidth: options.imageWidth, type: 'image/jpeg', quality: 0.85 });
      const imgHref = `images/page-${n}.jpg`;
      oebps.file(imgHref, img.blob);
      items.push({
        id: `img${n}`,
        href: imgHref,
        mediaType: 'image/jpeg',
        properties: n === 1 ? 'cover-image' : undefined,
      });
      const pageHref = `page-${n}.xhtml`;
      const head = `\n<meta name="viewport" content="width=${img.width}, height=${img.height}"/>
<style>html,body{margin:0;padding:0;}img{display:block;width:${img.width}px;height:${img.height}px;}</style>`;
      oebps.file(pageHref, xhtml(lang, ctx.labels.page(n), `<img src="${imgHref}" alt="${escapeXml(ctx.labels.page(n))}"/>`, head));
      items.push({ id: `p${n}`, href: pageHref, mediaType: 'application/xhtml+xml' });
      spine.push(`p${n}`);
      nav.push({ title: ctx.labels.page(n), href: pageHref });
      ctx.onProgress(n, pdf.numPages);
    }
  } else {
    const doc = await ctx.getText();
    lang = /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(doc.language) ? doc.language : 'en';

    if (options.epubCover) {
      const cover = await renderPage(pdf, 1, { maxWidth: 1200, type: 'image/jpeg', quality: 0.85 });
      oebps.file('images/cover.jpg', cover.blob);
      items.push({ id: 'cover-img', href: 'images/cover.jpg', mediaType: 'image/jpeg', properties: 'cover-image' });
      coverHref = 'cover.xhtml';
      oebps.file(
        coverHref,
        xhtml(lang, options.title, `<section epub:type="cover"><img class="page-img" src="images/cover.jpg" alt="${escapeXml(options.title)}"/></section>`),
      );
      items.push({ id: 'cover', href: coverHref, mediaType: 'application/xhtml+xml' });
      spine.push('cover');
    }

    // When page 1 is essentially a picture (a scanned cover), it is the cover:
    // don't repeat it as the first chapter.
    const firstPage = doc.pages[0];
    const coverIsPage1 =
      options.epubCover && !!firstPage && firstPage.blocks.some((b) => b.kind === 'figure' && b.coverage > 0.5);
    const content = coverIsPage1 ? { ...doc, pages: doc.pages.slice(1) } : doc;

    // Figures become image files in the book.
    const figureHrefs = new Map<Figure, string>();
    const figureSrc = (f: Figure) => {
      let href = figureHrefs.get(f);
      if (!href) {
        href = `images/figure-${figureHrefs.size + 1}.jpg`;
        figureHrefs.set(f, href);
        oebps.file(href, f.image);
        items.push({ id: `fig${figureHrefs.size}`, href, mediaType: 'image/jpeg' });
      }
      return href;
    };

    const chapters = splitChapters(content, ctx.labels.pageRange);
    chapters.forEach((ch, i) => {
      const href = `chapter-${i + 1}.xhtml`;
      const html = blocksToXhtml(ch.blocks, figureSrc);
      const body = ch.blocks[0]?.kind === 'heading' ? html : `<h2>${escapeXml(ch.title)}</h2>\n${html}`;
      oebps.file(href, xhtml(lang, ch.title, body));
      items.push({ id: `ch${i + 1}`, href, mediaType: 'application/xhtml+xml' });
      spine.push(`ch${i + 1}`);
      nav.push({ title: ch.title, href });
      ctx.onProgress(i + 1, chapters.length);
    });
  }

  // EPUB 3 navigation document plus an NCX for older readers.
  oebps.file(
    'nav.xhtml',
    xhtml(
      lang,
      ctx.labels.contents,
      `<nav epub:type="toc" id="toc"><h1>${escapeXml(ctx.labels.contents)}</h1><ol>
${nav.map((e) => `<li><a href="${e.href}">${escapeXml(e.title)}</a></li>`).join('\n')}
</ol></nav>`,
    ),
  );
  items.push({ id: 'nav', href: 'nav.xhtml', mediaType: 'application/xhtml+xml', properties: 'nav' });

  oebps.file(
    'toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${id}"/></head>
<docTitle><text>${escapeXml(options.title)}</text></docTitle>
<navMap>
${nav.map((e, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(e.title)}</text></navLabel><content src="${e.href}"/></navPoint>`).join('\n')}
</navMap>
</ncx>`,
  );
  items.push({ id: 'ncx', href: 'toc.ncx', mediaType: 'application/x-dtbncx+xml' });

  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const fxlMeta = fixedLayout
    ? `\n    <meta property="rendition:layout">pre-paginated</meta>\n    <meta property="rendition:spread">auto</meta>`
    : '';
  oebps.file(
    'content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${id}</dc:identifier>
    <dc:title>${escapeXml(options.title)}</dc:title>
    ${options.author ? `<dc:creator>${escapeXml(options.author)}</dc:creator>` : ''}
    <dc:language>${lang}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>${fxlMeta}
    ${items.some((i) => i.properties === 'cover-image') ? `<meta name="cover" content="${items.find((i) => i.properties === 'cover-image')!.id}"/>` : ''}
  </metadata>
  <manifest>
${items.map((i) => `    <item id="${i.id}" href="${i.href}" media-type="${i.mediaType}"${i.properties ? ` properties="${i.properties}"` : ''}/>`).join('\n')}
  </manifest>
  <spine toc="ncx">
${spine.map((s) => `    <itemref idref="${s}"/>`).join('\n')}
  </spine>
</package>`,
  );

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
  return { blob, fileName: `${ctx.fileBase}.epub` };
}
