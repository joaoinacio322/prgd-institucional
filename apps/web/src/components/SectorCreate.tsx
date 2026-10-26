import { useEffect, useState } from 'react';
import { api, catalogItems } from '../api';
import type { Organization } from '../types';
import { ErrorNotice, Form, Modal } from './Interface';
import InstitutionFields, {
  institutionForm,
  institutionPayload,
  sectorTypes,
} from './InstitutionFields';

type Result = {
  id?: string;
  batchId?: string;
  totalOrganizations: number;
  createdCount: number;
  existingCount: number;
  inactiveCount: number;
};
export default function SectorCreate({
  initialOrganizationId,
  onClose,
  onSaved,
}: {
  initialOrganizationId: string;
  onClose: () => void;
  onSaved: (message: string, organizationId: string) => void;
}) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [target, setTarget] = useState(initialOrganizationId);
  const [fields, setFields] = useState(institutionForm());
  const name = fields.name;
  const [review, setReview] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    catalogItems<Organization>('/api/orgaos')
      .then((items) => {
        if (!active) return;
        setOrganizations(items);
        setTarget((old) => (old === 'all' || items.some((org) => org.id === old) ? old : ''));
      })
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [retry]);

  async function save() {
    if (!target || busy || loading) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<Result>(
        '/api/setores',
        target === 'all'
          ? { allOrganizations: true, ...institutionPayload('setores', fields) }
          : { organizationId: target, ...institutionPayload('setores', fields) },
      );
      let message =
        target === 'all'
          ? `Setores criados: ${result.createdCount}. Cadastros já existentes: ${result.existingCount}.`
          : result.createdCount
            ? 'Setor cadastrado no órgão selecionado.'
            : 'Este setor já existe no órgão selecionado.';
      if (result.inactiveCount)
        message += ` ${result.inactiveCount} cadastro(s) permanecem inativos.`;
      onSaved(message, target === 'all' ? '' : target);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={review ? 'Confirmar cadastro em todos os órgãos' : 'Novo setor'}
      onClose={() => !busy && onClose()}
    >
      <ErrorNotice message={error} />
      {review ? (
        <>
          <dl className="permission-summary">
            <dt>Setor</dt>
            <dd>{name.trim()}</dd>
            <dt>Sigla</dt>
            <dd>{fields.code || 'Não informada'}</dd>
            <dt>Tipo</dt>
            <dd>{sectorTypes[fields.type] || 'Não informado'}</dd>
            <dt>Telefone</dt>
            <dd>{fields.phone || 'Não informado'}</dd>
            <dt>E-mail</dt>
            <dd>{fields.email || 'Não informado'}</dd>
            <dt>Destino</dt>
            <dd>Todos os órgãos ativos</dd>
            <dt>Órgãos consultados</dt>
            <dd>{organizations.length}</dd>
          </dl>
          <p className="modal-description">
            Será criado um registro independente em cada órgão ativo no momento da confirmação.
            Setores já existentes, inclusive inativos, serão preservados.
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setReview(false);
                setError('');
              }}
            >
              Voltar e ajustar
            </button>
            <button type="button" className="primary" disabled={busy} onClick={save}>
              {busy ? 'Cadastrando…' : 'Confirmar cadastro em todos'}
            </button>
          </div>
        </>
      ) : (
        <Form
          busy={busy}
          disabled={loading || !organizations.length}
          submitLabel={target === 'all' ? 'Revisar cadastro em todos' : 'Salvar setor'}
          onSubmit={async () => {
            if (target === 'all') {
              setError('');
              setReview(true);
            } else await save();
          }}
        >
          <label>
            Órgão de destino
            <select
              aria-label="Órgão de destino"
              required
              disabled={loading || busy}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="" disabled>
                {loading ? 'Carregando órgãos…' : 'Selecione um órgão ou todos'}
              </option>
              <option value="all">Todos os órgãos</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.code} · {org.name}
                </option>
              ))}
            </select>
          </label>
          <InstitutionFields
            kind="setores"
            value={fields}
            onChange={setFields}
            disabled={loading || busy}
          />
          <p className="field-help">
            Escolha um órgão específico ou Todos os órgãos para cadastrar o mesmo nome em cada órgão
            ativo. Órgãos cadastrados depois não são incluídos automaticamente.
          </p>
          {error && !organizations.length && (
            <button type="button" className="secondary" onClick={() => setRetry((old) => old + 1)}>
              Tentar carregar órgãos novamente
            </button>
          )}
        </Form>
      )}
    </Modal>
  );
}
