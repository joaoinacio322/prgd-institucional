declare global {
  interface Window {
    __PRGD_CONFIG__?: { apiBaseUrl?: string };
  }
}

/** Configuração pública de execução; nunca recebe credenciais ou parâmetros da URL da página. */
export function endpointFor(path: string, apiBaseUrl: string | undefined, pageOrigin: string) {
  const page = new URL(pageOrigin);
  const base = new URL(apiBaseUrl || page.origin);
  const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
  if (
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    !['http:', 'https:'].includes(base.protocol) ||
    (base.protocol === 'http:' &&
      (page.protocol !== 'http:' || !loopback(page.hostname) || !loopback(base.hostname)))
  )
    throw Error('Endereço da API inválido.');
  const target = new URL(path, base);
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    target.origin !== base.origin ||
    !/^\/(api|auth)(\/|$)/.test(target.pathname)
  )
    throw Error('Caminho da API inválido.');
  return {
    url: base.origin === page.origin ? path : target.href,
    credentials: base.origin === page.origin ? ('same-origin' as const) : ('include' as const),
  };
}

export function apiEndpoint(path: string) {
  return endpointFor(path, window.__PRGD_CONFIG__?.apiBaseUrl, window.location.origin);
}

export function authUrl(reauth = false) {
  return apiEndpoint('/auth/login' + (reauth ? '?reauth=1' : '')).url;
}
