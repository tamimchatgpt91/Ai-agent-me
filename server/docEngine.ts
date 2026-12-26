import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import type { OcrStructuredBlock } from './ai/gemini.ts';

export interface DocumentExportInput {
  title: string;
  direction: 'rtl' | 'ltr';
  detectedLanguage: 'ar' | 'en' | 'mixed';
  blocks: OcrStructuredBlock[];
  fidelityNotes?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hexNoHash(hex?: string): string {
  const clean = (hex || '0F172A').replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 3) {
    return clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  return clean.length === 6 ? clean.toUpperCase() : '0F172A';
}

function mapDocxAlignment(align: string, dir: 'rtl' | 'ltr') {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.BOTH;
    case 'left':
      return AlignmentType.LEFT;
    default:
      return dir === 'rtl' ? AlignmentType.RIGHT : AlignmentType.LEFT;
  }
}

export async function extractReadableText(
  buffer: Buffer,
  mimeType: string,
  fileName: string
): Promise<string | null> {
  const lower = fileName.toLowerCase();
  try {
    if (lower.endsWith('.docx') || mimeType.includes('wordprocessingml')) {
      const result = await mammoth.extractRawText({ buffer });
      return result.value.trim();
    }
    if (
      lower.endsWith('.xlsx') ||
      lower.endsWith('.xls') ||
      lower.endsWith('.csv') ||
      lower.endsWith('.ods') ||
      mimeType.includes('spreadsheet') ||
      mimeType === 'text/csv'
    ) {
      const wb = XLSX.read(buffer, { type: 'buffer' });
      const parts: string[] = [];
      for (const sheetName of wb.SheetNames.slice(0, 12)) {
        const sheet = wb.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        if (csv.trim()) {
          parts.push(`--- Sheet: ${sheetName} ---\n${csv}`);
        }
      }
      return parts.join('\n\n').trim();
    }
    if (
      lower.endsWith('.txt') ||
      lower.endsWith('.md') ||
      lower.endsWith('.html') ||
      lower.endsWith('.htm') ||
      lower.endsWith('.rtf') ||
      lower.endsWith('.json') ||
      mimeType.startsWith('text/')
    ) {
      return buffer.toString('utf8').slice(0, 60000);
    }
    return null;
  } catch {
    return null;
  }
}

export async function buildDocxBuffer(doc: DocumentExportInput): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [];

  for (const block of doc.blocks) {
    const isRtl = block.direction === 'rtl';
    const fontSizeHalfPt = Math.round((block.fontSize || (block.type === 'heading' ? 18 : 11)) * 2);
    const color = hexNoHash(block.color);

    if (block.type === 'table' && block.rows && block.rows.length > 0) {
      const rowsToRender = isRtl
        ? block.rows.map((r) => ({ ...r, cells: [...r.cells].reverse() }))
        : block.rows;
      const tableRows = rowsToRender.map((row, rIdx) => {
        const isHeader = Boolean(row.isHeader || rIdx === 0);
        return new TableRow({
          children: row.cells.map(
            (cellText) =>
              new TableCell({
                shading: isHeader
                  ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E2E8F0' }
                  : undefined,
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                },
                children: [
                  new Paragraph({
                    bidirectional: isRtl,
                    alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                    spacing: { before: 60, after: 60 },
                    children: [
                      new TextRun({
                        text: cellText,
                        bold: isHeader,
                        size: 20,
                        color: '0F172A',
                        rightToLeft: isRtl,
                        font: isRtl ? 'Arial' : 'Calibri',
                      }),
                    ],
                  }),
                ],
              })
          ),
        });
      });

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          visuallyRightToLeft: isRtl,
          rows: tableRows,
        })
      );
      children.push(new Paragraph({ text: '', spacing: { after: 140 } }));
      continue;
    }

    const headingLevel =
      block.type === 'heading'
        ? block.level === 1
          ? HeadingLevel.HEADING_1
          : block.level === 3
            ? HeadingLevel.HEADING_3
            : HeadingLevel.HEADING_2
        : undefined;

    children.push(
      new Paragraph({
        heading: headingLevel,
        bidirectional: isRtl,
        alignment: mapDocxAlignment(block.alignment, block.direction),
        spacing: {
          before: block.type === 'heading' ? 200 : 80,
          after: block.type === 'heading' ? 100 : 120,
          line: 300,
        },
        children: [
          new TextRun({
            text: block.text,
            bold: Boolean(block.bold || block.type === 'heading'),
            italics: Boolean(block.italic),
            size: fontSizeHalfPt,
            color,
            rightToLeft: isRtl,
            font: isRtl ? 'Arial' : 'Calibri',
          }),
        ],
      })
    );
  }

  const wordDoc = new Document({
    creator: 'Bayan Studio',
    title: doc.title,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
          },
        },
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(wordDoc));
}

export function buildXlsxBuffer(doc: DocumentExportInput): Buffer {
  const wb = XLSX.utils.book_new();
  const isRtl = doc.direction === 'rtl';

  // Summary sheet with all structured blocks
  const summaryRows: Array<Array<string | number>> = [
    ['Order', 'Type', 'Direction', 'Text / Summary'],
  ];
  for (const b of doc.blocks) {
    summaryRows.push([
      b.order + 1,
      b.type,
      b.direction.toUpperCase(),
      b.type === 'table' ? `${b.rows?.length || 0} table rows (see table sheet)` : b.text,
    ]);
  }
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 8 }, { wch: 14 }, { wch: 12 }, { wch: 80 }];
  if (isRtl) {
    summarySheet['!views'] = [{ rightToLeft: true }];
  }
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Document');

  let tableIndex = 0;
  for (const b of doc.blocks) {
    if (b.type === 'table' && b.rows && b.rows.length > 0) {
      tableIndex += 1;
      const aoa = b.rows.map((r) => r.cells);
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      if (isRtl || b.direction === 'rtl') {
        ws['!views'] = [{ rightToLeft: true }];
      }
      const maxCols = Math.max(...aoa.map((r) => r.length), 1);
      ws['!cols'] = Array.from({ length: maxCols }, () => ({ wch: 22 }));
      XLSX.utils.book_append_sheet(wb, ws, `Table_${tableIndex}`.slice(0, 31));
    }
  }

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

export async function buildPptxBuffer(doc: DocumentExportInput): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'Bayan Studio';
  pptx.title = doc.title;

  const titleSlide = pptx.addSlide();
  titleSlide.background = { color: '0F172A' };
  titleSlide.addText(doc.title, {
    x: 0.7,
    y: 2.0,
    w: 8.6,
    h: 1.5,
    fontSize: 32,
    bold: true,
    color: 'FFFFFF',
    align: doc.direction === 'rtl' ? 'right' : 'left',
  });
  titleSlide.addText('Generated by Bayan Studio', {
    x: 0.7,
    y: 3.6,
    w: 8.6,
    h: 0.5,
    fontSize: 14,
    color: '94A3B8',
    align: doc.direction === 'rtl' ? 'right' : 'left',
  });

  // Group blocks into clean slides (headings start new slides, tables get dedicated slides)
  let currentHeading = doc.title;
  let bufferLines: string[] = [];

  const flushTextSlide = () => {
    if (bufferLines.length === 0) return;
    const s = pptx.addSlide();
    s.background = { color: 'F8FAFC' };
    s.addText(currentHeading, {
      x: 0.6,
      y: 0.4,
      w: 8.8,
      h: 0.7,
      fontSize: 22,
      bold: true,
      color: '0F172A',
      align: doc.direction === 'rtl' ? 'right' : 'left',
    });
    s.addText(bufferLines.join('\n\n'), {
      x: 0.6,
      y: 1.3,
      w: 8.8,
      h: 3.9,
      fontSize: 14,
      color: '334155',
      valign: 'top',
      align: doc.direction === 'rtl' ? 'right' : 'left',
    });
    bufferLines = [];
  };

  for (const b of doc.blocks) {
    if (b.type === 'heading') {
      flushTextSlide();
      currentHeading = b.text;
    } else if (b.type === 'table' && b.rows?.length) {
      flushTextSlide();
      const s = pptx.addSlide();
      s.background = { color: 'FFFFFF' };
      s.addText(b.text || currentHeading, {
        x: 0.6,
        y: 0.35,
        w: 8.8,
        h: 0.6,
        fontSize: 18,
        bold: true,
        color: '0F172A',
        align: b.direction === 'rtl' ? 'right' : 'left',
      });
      const tableData = b.rows.slice(0, 12).map((r, rIdx) =>
        r.cells.slice(0, 8).map((c) => ({
          text: c,
          options: {
            bold: Boolean(r.isHeader || rIdx === 0),
            fill: { color: r.isHeader || rIdx === 0 ? 'E2E8F0' : 'FFFFFF' },
            color: '0F172A',
            fontSize: 11,
            align: (b.direction === 'rtl' ? 'right' : 'left') as 'right' | 'left',
          },
        }))
      );
      s.addTable(tableData, {
        x: 0.6,
        y: 1.1,
        w: 8.8,
        border: { pt: 0.5, color: 'CBD5E1' },
      });
    } else if (b.text.trim()) {
      bufferLines.push(b.text.trim());
      if (bufferLines.length >= 4) {
        flushTextSlide();
      }
    }
  }
  flushTextSlide();

  const out = await pptx.write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

export function buildHtmlString(doc: DocumentExportInput): string {
  const dir = doc.direction;
  const parts: string[] = [];

  for (const b of doc.blocks) {
    const bDir = b.direction;
    const align = b.alignment || (bDir === 'rtl' ? 'right' : 'left');
    const color = /^#[0-9a-fA-F]{3,8}$/.test(b.color || '') ? b.color : '#0f172a';
    const fontSize = b.fontSize || (b.type === 'heading' ? 20 : 14);
    const weight = b.bold || b.type === 'heading' ? '700' : '400';
    const fontStyle = b.italic ? 'italic' : 'normal';
    const baseStyle = `direction:${bDir};text-align:${align};color:${color};font-size:${fontSize}px;font-weight:${weight};font-style:${fontStyle};margin:0 0 12px 0;line-height:1.65;`;

    if (b.type === 'table' && b.rows?.length) {
      const thead = b.rows[0];
      const tbody = b.rows.slice(1);
      parts.push(
        `<div style="margin:16px 0;overflow-x:auto;"><table dir="${bDir}" style="width:100%;border-collapse:collapse;font-size:13px;">` +
          `<thead><tr>${thead.cells.map((c) => `<th style="border:1px solid #cbd5e1;background:#e2e8f0;padding:8px 10px;text-align:${bDir === 'rtl' ? 'right' : 'left'};">${escapeHtml(c)}</th>`).join('')}</tr></thead>` +
          `<tbody>${tbody.map((r) => `<tr>${r.cells.map((c) => `<td style="border:1px solid #cbd5e1;padding:7px 10px;text-align:${bDir === 'rtl' ? 'right' : 'left'};">${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>` +
          `</table></div>`
      );
    } else if (b.type === 'heading') {
      const tag = b.level === 1 ? 'h1' : b.level === 3 ? 'h3' : 'h2';
      parts.push(`<${tag} style="${baseStyle}">${escapeHtml(b.text)}</${tag}>`);
    } else if (b.type === 'formula') {
      parts.push(
        `<pre dir="ltr" style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;padding:10px 14px;font-family:monospace;font-size:13px;overflow-x:auto;">${escapeHtml(b.text)}</pre>`
      );
    } else {
      parts.push(`<p style="${baseStyle}">${escapeHtml(b.text).replace(/\n/g, '<br/>')}</p>`);
    }
  }

  return `<!doctype html>
<html lang="${doc.detectedLanguage === 'ar' ? 'ar' : 'en'}" dir="${dir}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(doc.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" rel="stylesheet"/>
<style>
  body { background:#f8fafc; margin:0; padding:32px; font-family:"IBM Plex Sans Arabic","Plus Jakarta Sans",system-ui,sans-serif; color:#0f172a; }
  .sheet { max-width:820px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; padding:48px 56px; box-shadow:0 1px 3px rgba(15,23,42,.04); }
  @media print { body { background:#fff; padding:0; } .sheet { border:none; box-shadow:none; padding:24px; } }
</style>
</head>
<body>
<main class="sheet">
${parts.join('\n')}
</main>
</body>
</html>`;
}

export function buildTxtString(doc: DocumentExportInput): string {
  const lines: string[] = [];
  for (const b of doc.blocks) {
    if (b.type === 'table' && b.rows?.length) {
      for (const r of b.rows) {
        lines.push(r.cells.join('\t'));
      }
      lines.push('');
    } else if (b.text.trim()) {
      lines.push(b.text.trim());
      lines.push('');
    }
  }
  return lines.join('\n').trim();
}

export function buildPdfBuffer(doc: DocumentExportInput): { buffer: Buffer; note?: string } {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const hasArabic = /[\u0600-\u06FF]/.test(
    doc.title + doc.blocks.map((b) => b.text + (b.rows?.flatMap((r) => r.cells).join(' ') || '')).join(' ')
  );

  let y = 56;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - margin) {
      pdf.addPage();
      y = 56;
    }
  };

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  const titleLines = pdf.splitTextToSize(hasArabic ? `[RTL Document] ${doc.title}` : doc.title, maxWidth);
  pdf.text(titleLines, margin, y);
  y += titleLines.length * 22 + 10;

  for (const b of doc.blocks) {
    if (b.type === 'table' && b.rows?.length) {
      for (const r of b.rows) {
        ensureSpace(20);
        pdf.setFont('helvetica', r.isHeader ? 'bold' : 'normal');
        pdf.setFontSize(9.5);
        const line = r.cells.join(' | ');
        const wrapped = pdf.splitTextToSize(line, maxWidth);
        pdf.text(wrapped, margin, y);
        y += wrapped.length * 13 + 4;
      }
      y += 10;
    } else if (b.text.trim()) {
      const size = b.type === 'heading' ? 13 : 10.5;
      pdf.setFont('helvetica', b.bold || b.type === 'heading' ? 'bold' : 'normal');
      pdf.setFontSize(size);
      const wrapped = pdf.splitTextToSize(b.text, maxWidth);
      ensureSpace(wrapped.length * (size * 1.35) + 8);
      pdf.text(wrapped, margin, y);
      y += wrapped.length * (size * 1.35) + 8;
    }
  }

  return {
    buffer: Buffer.from(pdf.output('arraybuffer')),
    note: hasArabic
      ? 'Arabic script requires full HarfBuzz glyph shaping; for pixel-accurate Arabic PDFs, use Print-to-PDF from the HTML Export view or download the DOCX file (both preserve native RTL shaping).'
      : undefined,
  };
}

export async function buildZipBuffer(entries: Array<{ name: string; data: Buffer }>): Promise<Buffer> {
  const zip = new JSZip();
  for (const entry of entries) {
    zip.file(entry.name, entry.data);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export function markdownToBlocks(title: string, markdown: string): OcrStructuredBlock[] {
  const hasArabic = /[\u0600-\u06FF]/.test(markdown);
  const lines = markdown.split(/\r?\n/);
  const blocks: OcrStructuredBlock[] = [];
  let order = 0;
  let tableBuffer: string[] = [];

  const flushTable = () => {
    if (tableBuffer.length < 2) {
      for (const l of tableBuffer) {
        if (l.trim()) {
          blocks.push({
            order: order++,
            type: 'paragraph',
            direction: /[\u0600-\u06FF]/.test(l) ? 'rtl' : 'ltr',
            alignment: /[\u0600-\u06FF]/.test(l) ? 'right' : 'left',
            text: l,
          });
        }
      }
      tableBuffer = [];
      return;
    }
    const rows = tableBuffer
      .filter((line) => !/^\|?[\s:-]+\|[\s|:-]*$/.test(line.trim()))
      .map((line, idx) => ({
        isHeader: idx === 0,
        cells: line
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim()),
      }));
    if (rows.length > 0) {
      blocks.push({
        order: order++,
        type: 'table',
        direction: hasArabic ? 'rtl' : 'ltr',
        alignment: hasArabic ? 'right' : 'left',
        text: title,
        rows,
      });
    }
    tableBuffer = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('|') && trimmed.includes('|')) {
      tableBuffer.push(trimmed);
      continue;
    }
    if (tableBuffer.length > 0) flushTable();
    if (!trimmed) continue;

    const lineRtl = /[\u0600-\u06FF]/.test(trimmed);
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        order: order++,
        type: 'heading',
        level: headingMatch[1].length,
        direction: lineRtl ? 'rtl' : 'ltr',
        alignment: lineRtl ? 'right' : 'left',
        bold: true,
        fontSize: headingMatch[1].length === 1 ? 20 : 15,
        text: headingMatch[2],
      });
    } else {
      blocks.push({
        order: order++,
        type: 'paragraph',
        direction: lineRtl ? 'rtl' : 'ltr',
        alignment: lineRtl ? 'right' : 'left',
        fontSize: 11,
        text: trimmed.replace(/\*\*/g, ''),
      });
    }
  }
  if (tableBuffer.length > 0) flushTable();
  if (blocks.length === 0) {
    blocks.push({
      order: 0,
      type: 'heading',
      level: 1,
      direction: hasArabic ? 'rtl' : 'ltr',
      alignment: hasArabic ? 'right' : 'left',
      text: title,
    });
  }
  return blocks;
}
