import { useState } from 'react';
import { api, ApiError } from '../api';
import { ErrorNotice, Form, ProtectedModal } from './Interface';
import Reauthentication from './Reauthentication';
import SearchSelect from './SearchSelect';
import type { Organization, Session } from '../types';

export default function MonitorStakeholder({
  person,
  authMode,
  onClose,
  onSaved,
}: {
  person: { id: string; name: string };
  authMode: Session['authMode'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reauth, setReauth] = useState(false);
  async function save() {
    if (!organization || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/stakeholders', {
        personMode: 'existing',
        personId: person.id,
        organizationId: organization.id,
      });
      onSaved();
    } catch (e) {
      setReauth(e instanceof ApiError && e.status === 428);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ProtectedModal title="Monitorar como stakeholder" onClose={onClose} busy={busy}>
      <p>{person.name}</p>
      <ErrorNotice message={error} />
      <Reauthentication needed={reauth} authMode={authMode} />
      <Form
        busy={busy}
        disabled={!organization}
        onSubmit={save}
        submitLabel="Incluir no monitoramento"
      >
        <SearchSelect
          label="Órgão"
          endpoint="/api/orgaos"
          value={organization}
          onChange={setOrganization}
          getLabel={(org) => org.code + ' · ' + org.name}
          required
        />
      </Form>
    </ProtectedModal>
  );
}
