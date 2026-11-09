#!/bin/sh
set -eu

# Valor público fornecido pelo job WEB da Arquitetura; nenhuma credencial é escrita.
: "${API_BASE_URL:?Configure API_BASE_URL com a origem HTTPS da API}"
case "$API_BASE_URL" in
    *[!A-Za-z0-9:./-]*)
        echo 'API_BASE_URL contém caracteres não permitidos.' >&2
        exit 1 ;;
esac
# O template fornece hostname DNS e HTTPS na porta padrão, sem porta explícita.
if ! printf '%s\n' "$API_BASE_URL" | grep -Eq '^https://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?/?$'; then
    echo 'API_BASE_URL deve conter somente uma origem HTTPS, sem credenciais ou caminho.' >&2
    exit 1
fi
printf 'window.__PRGD_CONFIG__ = {"apiBaseUrl":"%s"};\n' "${API_BASE_URL%/}" > /usr/share/nginx/html/prgd-config.js
