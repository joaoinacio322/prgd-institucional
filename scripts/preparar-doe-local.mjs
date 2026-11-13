import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function prepararDoeLocal(diretorio) {
  const arquivo = resolve(diretorio, '.env.doe.local');
  const conteudo =
    'DOE_INTEGRACAO_TOKEN=' +
    randomBytes(32).toString('hex') +
    '\n' +
    'DOE_RECEPTOR_URL=http://127.0.0.1:3000/api/integracao/doe/ocorrencias\n';
  try {
    await writeFile(arquivo, conteudo, { flag: 'wx', mode: 0o600 });
    return { criado: true };
  } catch (erro) {
    if (erro.code === 'EEXIST') return { criado: false };
    throw erro;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepararDoeLocal(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
    .then(({ criado }) => {
      console.log(
        criado
          ? 'Configuração DOE local criada em .env.doe.local. Segredo não exibido.'
          : 'Configuração .env.doe.local existente preservada.',
      );
    })
    .catch(() => {
      console.error('Não foi possível preparar a configuração DOE local.');
      process.exitCode = 1;
    });
}
