function pdfEscape(text = '') {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLines(text, maxChars = 86) {
  const lines = [];
  for (const p of String(text || '').split(/\r?\n/)) {
    const clean = p.replace(/\t/g, '    ');
    if (!clean.trim()) { lines.push(''); continue; }
    let rem = clean;
    while (rem.length > maxChars) {
      let cut = rem.lastIndexOf(' ', maxChars);
      if (cut < 30) cut = maxChars;
      lines.push(rem.slice(0, cut));
      rem = rem.slice(cut).trimStart();
    }
    lines.push(rem);
  }
  return lines;
}

export function gerarPDFBase64({ titulo = 'Resumo Executivo — Axygin', subtitulo = '', conteudo = '' }) {
  const lines = wrapLines(conteudo, 84);
  const perPage = 48;
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push(['']);

  const objects = [];
  const addObj = (body) => { objects.push(body); return objects.length; };
  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds = [];
  pages.forEach((pageLines, idx) => {
    const parts = ['BT'];
    if (idx === 0) {
      parts.push(`/F2 15 Tf 50 790 Td (${pdfEscape(titulo)}) Tj`);
      if (subtitulo) parts.push(`/F1 9 Tf 50 772 Td (${pdfEscape(subtitulo)}) Tj`);
      parts.push('/F1 10 Tf');
      let y = 746;
      for (const line of pageLines) {
        parts.push(`1 0 0 1 50 ${y} Tm (${pdfEscape(line)}) Tj`);
        y -= 14;
        if (y < 50) break;
      }
    } else {
      parts.push('/F1 10 Tf');
      let y = 790;
      for (const line of pageLines) {
        parts.push(`1 0 0 1 50 ${y} Tm (${pdfEscape(line)}) Tj`);
        y -= 14;
      }
    }
    parts.push('ET');
    const stream = parts.join('\n');
    const contentId = addObj(`<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 ${fontId} 0 R /F2 ${boldId} 0 R >> >> ` +
      `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8').toString('base64');
}
