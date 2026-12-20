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
  const paragraphs = String(text || '').split(/\r?\n/);
  for (const p of paragraphs) {
    const clean = p.replace(/\t/g, '    ');
    if (!clean.trim()) {
      lines.push('');
      continue;
    }
    let remaining = clean;
    while (remaining.length > maxChars) {
      let cut = remaining.lastIndexOf(' ', maxChars);
      if (cut < 30) cut = maxChars;
      lines.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut).trimStart();
    }
    lines.push(remaining);
  }
  return lines;
}

export function gerarPDFBase64({ titulo = 'Resumo Executivo Axygin', subtitulo = '', conteudo = '' }) {
  const lines = wrapLines(conteudo, 84);
  const linesPerPage = 48;
  const pages = [];

  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (!pages.length) pages.push(['']);

  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  // 1 Catalog (placeholder)
  const catalogId = addObj('');
  // 2 Pages (placeholder)
  const pagesId = addObj('');
  // 3 Font
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldFontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds = [];

  pages.forEach((pageLines, idx) => {
    const streamParts = [];
    streamParts.push('BT');
    if (idx === 0) {
      streamParts.push(`/F2 16 Tf 50 790 Td (${pdfEscape(titulo)}) Tj`);
      if (subtitulo) {
        streamParts.push(`/F1 9 Tf 50 772 Td (${pdfEscape(subtitulo)}) Tj`);
      }
      streamParts.push('/F1 10 Tf');
      let y = 748;
      for (const line of pageLines) {
        streamParts.push(`1 0 0 1 50 ${y} Tm (${pdfEscape(line)}) Tj`);
        y -= 14;
        if (y < 50) break;
      }
    } else {
      streamParts.push('/F1 10 Tf');
      let y = 790;
      for (const line of pageLines) {
        streamParts.push(`1 0 0 1 50 ${y} Tm (${pdfEscape(line)}) Tj`);
        y -= 14;
      }
    }
    streamParts.push('ET');
    const stream = streamParts.join('\n');

    const contentId = addObj(`<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 ${fontId} 0 R /F2 ${boldFontId} 0 R >> >> ` +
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
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return Buffer.from(pdf, 'utf8').toString('base64');
}
