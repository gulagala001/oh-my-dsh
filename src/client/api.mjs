// A closed drawer or a changed session can abort after headers arrive. Never
// turn that cancellation, or a truncated response, into a successful write.
export async function request(path, body, signal, { cache, fallback } = {}) {
  signal?.throwIfAborted();
  const init = { signal };
  if (cache) init.cache = cache;
  if (body !== undefined) {
    init.method = 'POST';
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  const { status } = response;
  let data;
  try { data = status === 204 || status === 205 ? {} : await response.json(); }
  catch (cause) {
    signal?.throwIfAborted();
    if (response.ok) throw Object.assign(Error('服务器未返回有效 JSON，请重试。', { cause }), { status, statusCode: status });
  }
  signal?.throwIfAborted();
  if (!response.ok) {
    const detail = typeof data?.error === 'string' ? data.error : data?.error?.message;
    throw Object.assign(Error(detail || fallback || 'HTTP ' + status), { status, statusCode: status });
  }
  return data;
}
export const api = (path, body, signal, options) => request('oh-my-dsh/api' + path, body, signal, options);
export const qs = values => new URLSearchParams(Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
