import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';

import { useAuth } from '../auth';
import { useI18n } from '../i18n';

export function LoginPage() {
  const { t } = useI18n();
  const { staff, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  if (staff) return <Navigate to="/" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailed(!(await login(email.trim(), password)));
    setBusy(false);
  }

  return (
    <div className="login">
      <div className="horn-band" />
      <form className="card" onSubmit={(e) => void submit(e)}>
        <img className="logo" src="/logo.webp" width="480" height="236" alt={t.appName} />
        <h1>{t.admin.login.heading}</h1>
        <label>
          {t.admin.login.email}
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t.admin.login.password}
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {failed && (
          <p className="notice" role="alert">
            {t.admin.login.failed}
          </p>
        )}
        <button className="primary" type="submit" disabled={busy}>
          {t.admin.login.submit}
        </button>
      </form>
    </div>
  );
}
