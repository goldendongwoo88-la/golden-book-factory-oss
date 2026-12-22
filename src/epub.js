// EPUB 3 조립기 — 의존성 없는 ZIP(store 방식) 구현
// EPUB = ZIP 컨테이너: mimetype(무압축, 첫 항목) + META-INF + OEBPS
import { Buffer } from 'node:buffer';

// ── CRC32 ──
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// ── ZIP (store only) ──
export function buildZip(entries) {
  // entries: [{name, data(Buffer|string)}] — 순서 유지 (mimetype 첫 번째!)
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);        // version needed
    local.writeUInt16LE(0x0800, 6);    // UTF-8 flag
    local.writeUInt16LE(0, 8);         // store
    local.writeUInt16LE(0, 10);        // time
    local.writeUInt16LE(0x21, 12);     // date (dummy 1980-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    // extra/comment/disk/attrs = 0
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuf]));
    offset += 30 + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

// ── EPUB ──
const escX = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 본문 텍스트 → XHTML 문단 (빈 줄 = 문단, [강조] 지원)
function paraHtml(text) {
  return String(text || '').split(/\n{2,}/).map(p => {
    const t = p.trim();
    if (!t) return '';
    const inner = escX(t).replace(/\n/g, '<br/>')
      .replace(/\[강조\]([\s\S]*?)\[\/강조\]/g, '<strong class="hl">$1</strong>');
    return `<p>${inner}</p>`;
  }).join('\n');
}

const CSS = `body{font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;line-height:1.85;margin:0 4%;color:#222}
h1{font-size:1.5em;margin:1.6em 0 .8em;border-bottom:2px solid #d4af37;padding-bottom:.3em}
h2{font-size:1.15em;margin:1.4em 0 .5em;color:#7a5c1e}
p{margin:.9em 0;text-align:justify}
.hl{background:#fff2b8;font-weight:bold}
.meta{color:#888;font-size:.85em}
.disc{font-size:.8em;color:#777;border-top:1px solid #ccc;margin-top:2em;padding-top:1em}`;

export function buildEpub({ title, author, intro, chapters, outro, disclaimer }) {
  const uid = 'urn:uuid:gbf-' + Date.now().toString(16);
  const chapterFiles = [];
  const manifest = [];
  const spine = [];
  const navLis = [];

  const addCh = (id, chTitle, bodyHtml) => {
    const file = `${id}.xhtml`;
    chapterFiles.push({
      name: `OEBPS/${file}`,
      data: `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko">
<head><meta charset="utf-8"/><title>${escX(chTitle)}</title><link rel="stylesheet" href="style.css"/></head>
<body><h1>${escX(chTitle)}</h1>
${bodyHtml}
</body></html>`,
    });
    manifest.push(`<item id="${id}" href="${file}" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="${id}"/>`);
    navLis.push(`<li><a href="${file}">${escX(chTitle)}</a></li>`);
  };

  addCh('title', title, `<p class="meta">${escX(author)}</p><p class="meta">${new Date().toISOString().slice(0, 10)} 초판</p>${intro ? paraHtml(intro) : ''}`);
  chapters.forEach((c, i) => addCh(`ch${i + 1}`, c.title, paraHtml(c.body)));
  if (outro) addCh('outro', '마치며', paraHtml(outro));
  if (disclaimer) addCh('legal', '일러두기·면책', paraHtml(disclaimer));

  const nav = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko">
<head><meta charset="utf-8"/><title>목차</title><link rel="stylesheet" href="style.css"/></head>
<body><nav epub:type="toc" id="toc"><h1>목차</h1><ol>
${navLis.join('\n')}
</ol></nav></body></html>`;

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ko">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${uid}</dc:identifier>
<dc:title>${escX(title)}</dc:title>
<dc:creator>${escX(author)}</dc:creator>
<dc:language>ko</dc:language>
<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z/, 'Z')}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="style.css" media-type="text/css"/>
${manifest.join('\n')}
</manifest>
<spine>
${spine.join('\n')}
</spine>
</package>`;

  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

  return buildZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: container },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/nav.xhtml', data: nav },
    { name: 'OEBPS/style.css', data: CSS },
    ...chapterFiles,
  ]);
}

// 인쇄용(PDF 저장용) 단일 HTML
export function buildPrintHtml({ title, author, intro, chapters, outro, disclaimer }) {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${escX(title)}</title>
<style>${CSS}
@page{margin:22mm 18mm}
.cover{height:90vh;display:flex;flex-direction:column;justify-content:center;text-align:center;page-break-after:always}
.cover h1{font-size:2.2em;border:none}
h1{page-break-before:always}
.cover h1{page-break-before:avoid}
@media print{.printhint{display:none}}
.printhint{position:fixed;top:8px;right:8px;background:#d4af37;color:#000;padding:8px 12px;font-size:13px;border-radius:4px}
</style></head><body>
<div class="printhint">Ctrl+P → "PDF로 저장"을 누르면 전자책 PDF가 됩니다</div>
<div class="cover"><h1>${escX(title)}</h1><p class="meta">${escX(author)}</p></div>
${intro ? `<h1>들어가며</h1>${paraHtml(intro)}` : ''}
${chapters.map(c => `<h1>${escX(c.title)}</h1>${paraHtml(c.body)}`).join('\n')}
${outro ? `<h1>마치며</h1>${paraHtml(outro)}` : ''}
${disclaimer ? `<div class="disc">${paraHtml(disclaimer)}</div>` : ''}
</body></html>`;
}
