import path from 'node:path';
import type { SourceType } from '../src/types.ts';

export interface ParsedFileResult {
  sourceType: SourceType;
  extractedText: string;
  needsMultimodalOcr: boolean;
  mimeType: string;
}

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/heic', 'image/heif']);

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

async function extractPptxText(buffer: Buffer): Promise<string> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      const numB = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      return numA - numB;
    });

  const sections: string[] = [];

  for (const slidePath of slideFiles) {
    const slideNum = slidePath.match(/slide(\d+)\.xml/i)?.[1] ?? '?';
    const xml = await zip.files[slidePath].async('string');
    const textMatches = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
      decodeXmlEntities(m[1]).trim()
    );
    const cleaned = textMatches.filter(Boolean).join(' ');
    if (cleaned) {
      sections.push(`Slide ${slideNum}: ${cleaned}`);
    }

    const notePath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    if (zip.files[notePath]) {
      const noteXml = await zip.files[notePath].async('string');
      const noteMatches = Array.from(noteXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
        decodeXmlEntities(m[1]).trim()
      );
      const noteText = noteMatches.filter(Boolean).join(' ');
      if (noteText) {
        sections.push(`Slide ${slideNum} Speaker Notes: ${noteText}`);
      }
    }
  }

  return sections.join('\n\n').trim();
}

export async function parseUploadedBuffer(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  isHandwrittenFlag: boolean
): Promise<ParsedFileResult> {
  const ext = path.extname(originalName).toLowerCase();
  const normalizedMime = mimeType.toLowerCase();

  if (normalizedMime === 'application/pdf' || ext === '.pdf') {
    return {
      sourceType: 'pdf',
      extractedText: '',
      needsMultimodalOcr: true,
      mimeType: 'application/pdf',
    };
  }

  if (IMAGE_MIMES.has(normalizedMime) || ['.png', '.jpg', '.jpeg', '.webp', '.heic'].includes(ext)) {
    const resolvedMime =
      normalizedMime === 'image/jpg'
        ? 'image/jpeg'
        : IMAGE_MIMES.has(normalizedMime)
          ? normalizedMime
          : ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : 'image/jpeg';

    return {
      sourceType: isHandwrittenFlag ? 'handwritten' : 'image',
      extractedText: '',
      needsMultimodalOcr: true,
      mimeType: resolvedMime,
    };
  }

  if (
    ext === '.docx' ||
    normalizedMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const { default: mammoth } = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    const text = result.value.trim();
    if (!text) {
      throw new Error('Could not extract readable text from this Word (.docx) document.');
    }
    return {
      sourceType: 'docx',
      extractedText: text,
      needsMultimodalOcr: false,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  if (
    ext === '.pptx' ||
    normalizedMime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    const text = await extractPptxText(buffer);
    if (!text) {
      throw new Error('Could not extract readable slide text from this PowerPoint (.pptx) file.');
    }
    return {
      sourceType: 'pptx',
      extractedText: text,
      needsMultimodalOcr: false,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    };
  }

  if (ext === '.txt' || ext === '.md' || normalizedMime.startsWith('text/')) {
    const text = buffer.toString('utf8').trim();
    if (!text) {
      throw new Error('The uploaded text file is empty.');
    }
    return {
      sourceType: 'text',
      extractedText: text,
      needsMultimodalOcr: false,
      mimeType: 'text/plain',
    };
  }

  throw new Error(
    'Unsupported file format. Please upload PDF, DOCX, PPTX, PNG/JPG/WEBP images, handwritten note photos, or TXT/MD files.'
  );
}
