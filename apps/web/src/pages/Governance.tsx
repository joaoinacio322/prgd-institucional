import type { Session } from '../types';
import Memberships from './Memberships';
import AuditHistory from './AuditHistory';
export default function Governance({
  kind,
  personId,
  authMode,
}: {
  kind: 'vinculos' | 'auditoria';
  personId: string;
  authMode: Session['authMode'];
}) {
  return kind === 'vinculos' ? (
    <Memberships personId={personId} authMode={authMode} />
  ) : (
    <AuditHistory />
  );
}
