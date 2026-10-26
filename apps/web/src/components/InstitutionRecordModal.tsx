import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Context } from '../types';
import { Modal, Form, ErrorNotice } from './Interface';
import InstitutionFields, {
  institutionForm,
  institutionPayload,
  type InstitutionKind,
} from './InstitutionFields';
export type InstitutionMode = 'view' | 'edit' | 'delete' | 'create';
export type InstitutionDetail = {
  record: Record<string, any>;
  impact: Record<string, number> | null;
};
export function CatalogImpact({ impact }: { impact: Record<string, number> | null }) {
  return impact ? (
    <div className="detail-box">
      <span>{impact.sectors} setor(es) ativo(s)</span>
      <span>{impact.memberships} vínculo(s) de gestão no prazo</span>
      <span>{impact.participants} colaborador(es) ativo(s)</span>
      <span>{impact.registrations} inscrição(ões) no histórico</span>
    </div>
  ) : null;
}
export default function InstitutionRecordModal({
  kind,
  id,
  mode,
  ctx,
  onClose,
  onSaved,
}: {
  kind: InstitutionKind;
  id?: string;
  mode: InstitutionMode;
  ctx: Context;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [value, setValue] = useState(institutionForm());
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  const [loading, setLoading] = useState(mode !== 'create');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [retry, setRetry] = useState(0);
  const proposal = ctx.role === 'grgd' && mode !== 'create';
  const blocked =
    mode === 'delete' && kind === 'orgaos' && ctx.role === 'admin' && id === ctx.organizationId;
  useEffect(() => {
    if (mode === 'create') return;
    let active = true;
    setLoading(true);
    setError('');
    api<InstitutionDetail>('/api/' + kind + '/' + id)
      .then((data) => {
        if (active) {
          setDetail(data);
          setValue(institutionForm(data.record));
        }
      })
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, kind, mode, retry]);
  async function save() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ status?: string }>(
        '/api/' +
          kind +
          (mode === 'create' ? '' : '/' + id + '/' + (mode === 'delete' ? 'excluir' : 'editar')),
        mode === 'create'
          ? institutionPayload(kind, value)
          : {
              expectedVersion: detail!.record.version,
              reason,
              ...(mode === 'edit' ? { data: institutionPayload(kind, value) } : {}),
            },
      );
      onSaved(
        result.status === 'pending'
          ? 'Solicitação enviada para aprovação do administrador PRGD.'
          : mode === 'create'
            ? 'Cadastro salvo.'
            : mode === 'delete'
              ? 'Cadastro excluído dos ativos. Histórico preservado.'
              : 'Cadastro atualizado.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const title =
    mode === 'view'
      ? 'Ficha do ' + (kind === 'orgaos' ? 'órgão' : 'setor')
      : mode === 'create'
        ? 'Novo órgão'
        : mode === 'delete'
          ? proposal
            ? 'Solicitar exclusão'
            : 'Excluir cadastro'
          : proposal
            ? 'Solicitar edição'
            : 'Editar cadastro';
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <ErrorNotice message={error} />
      {error && detail && (
        <button className="secondary" disabled={busy} onClick={() => setRetry((n) => n + 1)}>
          Recarregar ficha
        </button>
      )}
      {loading ? (
        <p className="modal-description">Carregando ficha…</p>
      ) : mode !== 'create' && !detail ? (
        <button className="secondary" onClick={() => setRetry((n) => n + 1)}>
          Recarregar ficha
        </button>
      ) : (
        <>
          {detail?.record.organization_name && (
            <p className="modal-description">Órgão: {detail.record.organization_name}</p>
          )}
          {mode === 'view' ? (
            <InstitutionFields kind={kind} value={value} onChange={setValue} readOnly />
          ) : (
            <div className={mode === 'delete' ? 'catalog-delete-form' : undefined}>
              <Form
                busy={busy}
                disabled={
                  blocked ||
                  Boolean(
                    detail &&
                      (!detail.record.active || detail.record.organization_active === false),
                  )
                }
                onSubmit={save}
                submitLabel={
                  mode === 'delete'
                    ? proposal
                      ? 'Enviar solicitação de exclusão'
                      : 'Confirmar exclusão'
                    : mode === 'create'
                      ? 'Salvar cadastro'
                      : proposal
                        ? 'Enviar para aprovação'
                        : 'Salvar alteração'
                }
              >
                {mode === 'delete' ? (
                  <>
                    <h3>{detail!.record.name}</h3>
                    <p className="modal-description">
                      O registro sairá dos cadastros ativos e impedirá novos usos. Inscrições e
                      auditoria serão preservadas.
                    </p>
                    <CatalogImpact impact={detail!.impact} />
                    {blocked && (
                      <p className="notice">
                        O órgão do seu vínculo administrativo atual não pode ser excluído. Reatribua
                        o acesso antes de excluí-lo.
                      </p>
                    )}
                  </>
                ) : (
                  <InstitutionFields
                    kind={kind}
                    value={value}
                    onChange={setValue}
                    disabled={busy}
                  />
                )}
                {mode !== 'create' && (
                  <label>
                    {proposal
                      ? 'Justificativa da solicitação'
                      : mode === 'delete'
                        ? 'Motivo da exclusão'
                        : 'Motivo da alteração'}
                    <textarea
                      required
                      minLength={3}
                      maxLength={300}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                )}
                {proposal && (
                  <p className="notice">
                    Os dados atuais serão mantidos até a decisão do administrador PRGD.
                  </p>
                )}
              </Form>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
