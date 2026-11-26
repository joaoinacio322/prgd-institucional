import type { AccessProfile } from '../types';
import { profileLabels } from './AccessProfiles';
import { Modal } from './Interface';

export default function ProfileConfirmation({
  title,
  name,
  profile,
  onClose,
  onConfirm,
}: {
  title: string;
  name: string;
  profile: AccessProfile;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      title={title}
      role="alertdialog"
      dismissOnEscape
      confirmOnDirty={false}
      onClose={onClose}
    >
      <p>
        <strong>{name}</strong> · {profileLabels[profile]}
      </p>
      <div className="form-actions">
        <button className="secondary" type="button" autoFocus onClick={onClose}>
          Voltar
        </button>
        <button className="primary" type="button" onClick={onConfirm}>
          Confirmar
        </button>
      </div>
    </Modal>
  );
}
