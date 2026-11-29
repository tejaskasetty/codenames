import { Buffer } from 'buffer';
import { HTTPParser } from 'http-parser-js';

export type HttpHandler = (request: Request) => Promise<Response>;

/** One bounded HTTP/1 request per connection, shared by native sockets and real-socket tests. */
export function createHttpConnection(handle: HttpHandler, send: (response: Uint8Array) => void) {
  const parser = new HTTPParser(HTTPParser.REQUEST); parser.maxHeaderSize = 16384;
  let complete = false; let sent = false; let bodyBytes = 0; let method = 'GET'; let path = '/';
  const headers = new Headers(); const chunks: Buffer[] = [];
  const timeout = setTimeout(() => fail(408, 'Request timed out.'), 15000);
  const emit = async (response: Response) => {
    if (sent) return; sent = true; clearTimeout(timeout);
    try {
      const body = Buffer.from(await response.text(), 'utf8');
      const lines = [`HTTP/1.1 ${response.status} ${response.statusText || 'Response'}`];
      response.headers.forEach((value, name) => { if (!['content-length','connection','transfer-encoding'].includes(name.toLowerCase())) lines.push(`${name}: ${value}`); });
      lines.push(`Content-Length: ${body.length}`, 'Connection: close', '', '');
      send(Buffer.concat([Buffer.from(lines.join('\r\n')), method === 'HEAD' ? Buffer.alloc(0) : body]));
    } catch { send(Buffer.from('HTTP/1.1 500 Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')); }
  };
  function fail(status: number, message: string) {
    if (complete || sent) return;
    complete = true; parser.pause();
    void emit(new Response(JSON.stringify({ error: message }), { status, headers: { 'content-type': 'application/json' } }));
  }
  const addHeaders = (values: string[]) => { for (let i = 0; i < values.length; i += 2) headers.append(values[i], values[i + 1]); };
  parser[HTTPParser.kOnHeaders] = (values, url) => { addHeaders(values); if (url) path = url; };
  parser[HTTPParser.kOnHeadersComplete] = info => {
    if (complete) return 1;
    method = HTTPParser.methods[info.method]; path = info.url || path; addHeaders(info.headers || []);
    if (info.upgrade || !path.startsWith('/') || path.startsWith('//')) { fail(400, 'Unsupported request.'); return 1; }
    if (Number(headers.get('content-length') || 0) > 8192) { fail(413, 'Request is too large.'); return 1; }
    if (headers.has('expect')) { fail(417, 'Unsupported expectation.'); return 1; }
  };
  parser[HTTPParser.kOnBody] = (chunk, offset, length) => {
    if (complete) return; bodyBytes += length;
    if (bodyBytes > 8192) { fail(413, 'Request is too large.'); return; }
    chunks.push(Buffer.from(chunk.subarray(offset, offset + length)));
  };
  parser[HTTPParser.kOnMessageComplete] = () => {
    if (complete) return; complete = true; parser.pause();
    void (async () => {
      try {
        if (bodyBytes && ['GET','HEAD'].includes(method)) throw new Error('Unexpected body');
        const request = new Request(`http://codenames.local${path}`, { method, headers,
          ...(!['GET','HEAD'].includes(method) ? { body: Buffer.concat(chunks).toString('utf8') } : {}) });
        await emit(await handle(request));
      } catch { await emit(new Response('{"error":"Invalid request."}', { status: 400, headers: { 'content-type': 'application/json' } })); }
    })();
  };
  return {
    feed(data: Uint8Array) {
      if (complete) return;
      try { const result = parser.execute(Buffer.from(data)); if (result instanceof Error) fail(400, 'Invalid HTTP request.'); }
      catch { fail(400, 'Invalid HTTP request.'); }
    },
    close() { clearTimeout(timeout); complete = true; parser.close(); },
  };
}
