import { useState, type FormEvent } from 'react';

import { ErrorNotice, Modal } from './components';
import { useI18n } from './i18n';

interface Props {
  item: { name_en: string; name_ta: string };
  onSave: (names: { name_en: string; name_ta: string }) => Promise<unknown>;
}

/** Corrects the Tamil and English name of a place or a master data row. */
export function EditNames({ item, onSave }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [names, setNames] = useState({ name_en: '', name_ta: '' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  function start() {
    setNames({ name_en: item.name_en, name_ta: item.name_ta });
    setFailed(false);
    setOpen(true);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      await onSave({ name_en: names.name_en.trim(), name_ta: names.name_ta.trim() });
      setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" onClick={start}>
        {t.admin.common.editName}
      </button>
      {open && (
        <Modal label={t.admin.common.editName} onClose={() => setOpen(false)}>
          <form className="edit-names" onSubmit={(e) => void submit(e)}>
            <label>
              {t.admin.field.nameTa}
              <input required value={names.name_ta} onChange={(e) => setNames({ ...names, name_ta: e.target.value })} />
            </label>
            <label>
              {t.admin.field.nameEn}
              <input required value={names.name_en} onChange={(e) => setNames({ ...names, name_en: e.target.value })} />
            </label>
            {failed && <ErrorNotice />}
            <div className="actions">
              <button type="submit" className="primary" disabled={busy || !names.name_en.trim() || !names.name_ta.trim()}>
                {t.admin.common.save}
              </button>
              <button type="button" onClick={() => setOpen(false)}>
                {t.admin.common.close}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
