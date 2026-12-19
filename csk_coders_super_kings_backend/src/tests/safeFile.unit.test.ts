import type { Response } from 'express';
import { safeMime, sendStoredFile } from '../lib/safeFile';

function fakeRes() {
  const headers: Record<string, string> = {};
  let body: Buffer | undefined;
  const res = { setHeader: (k: string, v: string) => void (headers[k] = v), end: (b: Buffer) => void (body = b) } as unknown as Response;
  return { res, headers, body: () => body };
}
const send = (mime: string | null, download = false, name = 'proof.pdf') => {
  const r = fakeRes();
  sendStoredFile(r.res, { data: Buffer.from('x'), mime, fileName: name }, { download });
  return r;
};

describe('serving stored files', () => {
  it('a PDF stays a PDF, inline, with no sandbox policy (the browser viewer needs it)', () => {
    const { headers } = send('application/pdf');
    expect(headers['Content-Type']).toBe('application/pdf');
    expect(headers['Content-Disposition']).toMatch(/^inline;/);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Cache-Control']).toBe('private, no-store');
    expect(headers['Content-Security-Policy']).toBeUndefined();
  });

  it('?download=1 gives an attachment', () => {
    expect(send('application/pdf', true).headers['Content-Disposition']).toMatch(/^attachment;/);
  });

  it('images are inline but locked down by CSP', () => {
    const { headers } = send('image/png', false, 'shot.png');
    expect(headers['Content-Type']).toBe('image/png');
    expect(headers['Content-Disposition']).toMatch(/^inline;/);
    expect(headers['Content-Security-Policy']).toContain("default-src 'none'");
    expect(headers['Content-Security-Policy']).toContain('sandbox');
  });

  it.each(['text/html', 'image/svg+xml', 'application/javascript', 'text/html; charset=utf-8', '', null])(
    'a stored type of %p is never shown inline: it goes out as an opaque download',
    (mime) => {
      const { headers } = send(mime as string | null, false, 'evil.html');
      expect(headers['Content-Type']).toBe('application/octet-stream');
      expect(headers['Content-Disposition']).toMatch(/^attachment;/);
      expect(headers['Content-Security-Policy']).toContain('sandbox');
    },
  );

  it('the type is matched ignoring case and parameters', () => {
    expect(safeMime('Application/PDF; charset=binary')).toBe('application/pdf');
  });

  it('the file name cannot break out of the header', () => {
    const { headers } = send('application/pdf', false, 'a"b\r\nSet-Cookie: x=1.pdf');
    expect(headers['Content-Disposition']).not.toMatch(/[\r\n]/);
    expect(headers['Content-Disposition'].split(';')[1]).not.toContain('"b');
  });
});
