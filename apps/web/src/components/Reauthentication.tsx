import { authUrl } from '../api-origin';
import type { Session } from '../types';
export default function Reauthentication({
  needed,
  authMode,
}: {
  needed: boolean;
  authMode: Session['authMode'];
}) {
  if (!needed) return null;
  return authMode === 'development' ? (
    <p className="field-help">
      No teste local, feche esta janela, saia e entre novamente com a mesma conta. Depois repita a
      operação.
    </p>
  ) : (
    <a className="secondary" href={authUrl(true)}>
      Confirmar novamente minha identidade
    </a>
  );
}
