import type { RequestHandler } from 'express';
import multer from 'multer';
import { AppError, validation } from '../lib/errors';

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

/** Checks the file's first bytes, so a renamed file can't pass as an image. */
export function sniffImage(buf: Buffer): ImageMime | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const LABEL: Record<ImageMime, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPG', 'image/webp': 'WebP' };

const MULTER_MESSAGES = (field: string, label: string, mb: number): Record<string, [string, string]> => ({
  LIMIT_FILE_SIZE: [field, `${label} must be ${mb} MB or smaller`],
  LIMIT_FILE_COUNT: [field, `Attach one ${label.toLowerCase()} at most`],
  LIMIT_UNEXPECTED_FILE: [field, `Attach one ${label.toLowerCase()}, in the "${field}" field`],
  LIMIT_FIELD_COUNT: ['body', 'Too many fields'],
  LIMIT_PART_COUNT: ['body', 'Too many fields'],
  LIMIT_FIELD_VALUE: ['body', 'A field is too long'],
  LIMIT_FIELD_KEY: ['body', 'A field name is too long'],
});

/**
 * multipart/form-data with one optional image in `field`, held in memory. The declared type and the
 * file's own bytes must both be one of `types`. Every upload problem becomes the standard 400.
 */
export function imageUpload(
  field: string,
  opts: { label: string; maxBytes: number; types: readonly ImageMime[]; fields?: number },
): RequestHandler {
  const wrongType = `${opts.label} must be a ${opts.types.map((t) => LABEL[t]).join(' or ')}`.replace(/ or (?=[^ ]+ or )/g, ', ');
  const messages = MULTER_MESSAGES(field, opts.label, Math.round(opts.maxBytes / (1024 * 1024)));
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: opts.maxBytes, files: 1, fields: opts.fields ?? 5, fieldSize: 4 * 1024, parts: (opts.fields ?? 5) + 1 },
    fileFilter: (_req, file, cb) => {
      if ((opts.types as readonly string[]).includes(file.mimetype)) cb(null, true);
      else cb(validation({ [field]: wrongType }));
    },
  }).single(field);

  return (req, res, next) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        const file = req.file;
        if (file) {
          const actual = sniffImage(file.buffer);
          if (!actual || !opts.types.includes(actual)) return next(validation({ [field]: wrongType }));
          file.mimetype = actual; // trust the bytes, not the client's label
        }
        return next();
      }
      if (err instanceof AppError) return next(err);
      if (err instanceof multer.MulterError) {
        const [f, message] = messages[err.code] ?? ['body', 'Invalid upload'];
        return next(validation({ [f]: message }));
      }
      return next(validation({ body: 'Malformed upload' })); // busboy: malformed multipart body
    });
  };
}

// ---------------------------------------------------------------- uses

export const SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg'] as const;

/** Support tickets: optional PNG/JPG screenshot, <= 5 MB. */
export const screenshot = imageUpload('screenshot', { label: 'Screenshot', maxBytes: SCREENSHOT_MAX_BYTES, types: SCREENSHOT_TYPES });

/** Profile photo: PNG/JPG/WebP, <= 5 MB (cropped to 256 px afterwards). */
export const profilePhoto = imageUpload('photo', {
  label: 'Photo',
  maxBytes: 5 * 1024 * 1024,
  types: ['image/png', 'image/jpeg', 'image/webp'],
  fields: 0,
});

/** Setup wizard: one spreadsheet in the "file" field, held in memory (<= 5 MB). The content is checked by the importer. */
export const DATA_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const dataFile: RequestHandler = (req, res, next) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: DATA_FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
  }).single('file');
  upload(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE' ? 'This file is over 5 MB. Split it and upload each part.' : 'Attach one file in the "file" field';
      return next(validation({ file: msg }));
    }
    return next(validation({ body: 'Malformed upload' }));
  });
};

/**
 * Integrations: one CSV or Excel file in "file", plus an optional "source" (which system it belongs to), held in memory.
 * The rows are counted by the importer.
 */
export const IMPORT_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const importFile: RequestHandler = (req, res, next) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: IMPORT_FILE_MAX_BYTES, files: 1, fields: 2, fieldSize: 100, parts: 3 },
  }).single('file');
  upload(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE' ? 'This file is over 10 MB. Split it and upload each part.' : 'Attach one file in the "file" field';
      return next(validation({ file: msg }));
    }
    return next(validation({ body: 'Malformed upload' }));
  });
};

/** Contracts: one PDF in the "file" field, held in memory (<= 20 MB). The bytes must be a PDF, whatever the name says. */
export const CONTRACT_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const contractPdf: RequestHandler = (req, res, next) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: CONTRACT_FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
  }).single('file');
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The document must be 20 MB or smaller' : 'Attach one PDF in the "file" field';
      return next(validation({ file: msg }));
    }
    if (err) return next(validation({ body: 'Malformed upload' }));
    const file = req.file;
    if (!file) return next(validation({ file: 'Attach the contract as a PDF' }));
    const b = file.buffer;
    if (b.length < 5 || b.subarray(0, 5).toString('latin1') !== '%PDF-') {
      return next(validation({ file: 'The document must be a PDF' }));
    }
    file.mimetype = 'application/pdf'; // trust the bytes, not the client's label
    return next();
  });
};

/**
 * Manual entry: JSON as usual, or multipart with a "data" JSON field and one optional PDF/PNG/JPG in "file" (<= 10 MB).
 * Multipart bodies are turned into the same { fields, duplicateAction } shape a JSON body has.
 */
export const MANUAL_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const manualBody: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MANUAL_FILE_MAX_BYTES, files: 1, fields: 2, fieldSize: 64 * 1024, parts: 3 },
  }).single('file');
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The file must be 10 MB or smaller' : 'Attach one file in the "file" field';
      return next(validation({ file: msg }));
    }
    if (err) return next(validation({ body: 'Malformed upload' }));
    try {
      const raw = (req.body as { data?: string } | undefined)?.data;
      req.body = raw ? JSON.parse(raw) : {};
    } catch {
      return next(validation({ data: 'The form data is not valid JSON' }));
    }
    const file = req.file;
    if (file) {
      const b = file.buffer;
      const mime = b.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : sniffImage(b);
      if (!mime || mime === 'image/webp') return next(validation({ file: 'Attach a PDF, PNG or JPG' }));
      file.mimetype = mime;
    }
    return next();
  });
};

/** Execution proof: one PDF, PNG or JPG in the "file" field (<= 10 MB) plus the text fields `kind` and `amount`. The bytes decide the type. */
export const PROOF_MAX_BYTES = 10 * 1024 * 1024;
export const proofFile: RequestHandler = (req, res, next) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: PROOF_MAX_BYTES, files: 1, fields: 3, fieldSize: 4 * 1024, parts: 4 },
  }).single('file');
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The proof must be 10 MB or smaller' : 'Attach one file in the "file" field';
      return next(validation({ file: msg }));
    }
    if (err) return next(validation({ body: 'Malformed upload' }));
    const file = req.file;
    if (!file) return next(validation({ file: 'Attach the invoice, credit note or screenshot' }));
    const b = file.buffer;
    if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') file.mimetype = 'application/pdf';
    else {
      const image = sniffImage(b);
      if (image !== 'image/png' && image !== 'image/jpeg') return next(validation({ file: 'The proof must be a PDF, PNG or JPG' }));
      file.mimetype = image; // trust the bytes, not the client's label
    }
    return next();
  });
};

/* ---------------------------------------------------------------- read a contract with AI */

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export type ContractDocMime = 'application/pdf' | typeof DOCX_MIME | 'image/png' | 'image/jpeg';

/**
 * PDF, Word (.docx), PNG or JPG, from the file's own bytes. A .docx is a zip whose entries include
 * word/document.xml (entry names are stored as plain text in the zip's headers).
 */
export function sniffDocument(buf: Buffer): ContractDocMime | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    return buf.includes('word/document.xml', 0, 'latin1') ? DOCX_MIME : null;
  }
  const image = sniffImage(buf);
  return image === 'image/png' || image === 'image/jpeg' ? image : null;
}

/**
 * Read a contract with AI: one PDF, Word file, PNG or JPG in "file", held in memory (<= 20 MB).
 * Too large is 413 FILE_TOO_LARGE; a missing file or another type is the standard 400. The bytes decide the type.
 */
export const contractUpload: RequestHandler = (req, res, next) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: CONTRACT_FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
  }).single('file');
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError(413, 'FILE_TOO_LARGE', 'The file must be 20 MB or smaller', { file: 'The file must be 20 MB or smaller' }));
      }
      return next(validation({ file: 'Attach one file in the "file" field' }));
    }
    if (err) return next(validation({ body: 'Malformed upload' }));
    const file = req.file;
    if (!file) return next(validation({ file: 'Attach the contract: a PDF, Word file (.docx), PNG or JPG' }));
    const mime = sniffDocument(file.buffer);
    if (!mime) return next(validation({ file: 'Attach a PDF, Word file (.docx), PNG or JPG' }));
    file.mimetype = mime; // trust the bytes, not the client's label
    return next();
  });
};

/**
 * Add a subscription: JSON as usual, or multipart with a "data" JSON field (the same body) and one optional
 * contract in "contract": a PDF or Word (.docx) file, <= 20 MB. The bytes decide the type, whatever the name says.
 */
export const subscriptionBody: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: CONTRACT_FILE_MAX_BYTES, files: 1, fields: 2, fieldSize: 64 * 1024, parts: 3 },
  }).single('contract');
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The contract must be 20 MB or smaller' : 'Attach one file in the "contract" field';
      return next(validation({ contract: msg }));
    }
    if (err) return next(validation({ body: 'Malformed upload' }));
    try {
      const raw = (req.body as { data?: string } | undefined)?.data;
      req.body = raw ? JSON.parse(raw) : {};
    } catch {
      return next(validation({ data: 'The form data is not valid JSON' }));
    }
    const file = req.file;
    if (file) {
      const mime = sniffDocument(file.buffer);
      if (mime !== 'application/pdf' && mime !== DOCX_MIME) return next(validation({ contract: 'The contract must be a PDF or Word (.docx) file' }));
      file.mimetype = mime;
    }
    return next();
  });
};
