let csrfToken: string | undefined;
export function setCsrf(token?: string) {
  csrfToken = token;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
  ) {
    super(message);
  }
}
async function request(path: string, body?: unknown, method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') {
  const response = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    credentials: 'same-origin',
    headers:
      body === undefined
        ? {}
        : {
            'Content-Type': 'application/json',
            ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
          },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    let message = 'Não foi possível concluir a operação.',
      code = 'REQUEST_FAILED';
    try {
      const data = await response.json();
      message = data.error || message;
      code = data.code || code;
    } catch {}
    if (
      typeof window !== 'undefined' &&
      path !== '/api/session' &&
      (response.status === 401 || ['MEMBERSHIP_REQUIRED', 'MEMBERSHIP_INACTIVE'].includes(code))
    )
      window.dispatchEvent(new Event('prgd:access-changed'));
    throw new ApiError(message, code, response.status);
  }
  return response;
}
export async function api<T>(
  path: string,
  body?: unknown,
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
): Promise<T> {
  return (await request(path, body, method)).json();
}
export async function exportRegistrations(body: Record<string, string>) {
  const response = await request('/api/inscricoes/exportar', body);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'prgd-inscricoes.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function exportAttendance(body: Record<string, string>) {
  const response = await request('/api/presencas/exportar', body);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'prgd-presencas.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Carrega todas as páginas de um catálogo usado em seletores, sem cortar em 100 itens. */
export async function catalogItems<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const result: { items: T[]; nextOffset: number | null } = await api(
      path + (path.includes('?') ? '&' : '?') + 'limit=100&offset=' + offset,
    );
    items.push(...result.items);
    offset = result.nextOffset;
  }
  return items;
}

export async function printAttendance(body: Record<string, string>) {
  const view = window.open('', '_blank');
  if (!view) throw new Error('Permita abrir a janela de impressão neste navegador.');
  view.opener = null;
  try {
    const response = await request('/api/presencas/imprimir', body);
    const html = await response.text();
    view.document.open();
    view.document.write(html);
    view.document.close();
    view.onload = () => {
      view.focus();
      view.print();
    };
  } catch (e) {
    view.close();
    throw e;
  }
}

/** Downloads privados usam a mesma sessão, origem e CSRF das demais ações. */
export async function downloadFile(path: string, body: unknown, filename: string) {
  const response = await request(path, body);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
