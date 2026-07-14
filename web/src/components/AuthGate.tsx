import { FormEvent, ReactNode, useEffect, useState } from "react";
import { api } from "@/api/client";
import {
  clearSession,
  getAccessToken,
  getSessionUser,
  saveSession,
  SessionUser,
} from "@/auth/session";

interface AuthResponse {
  accessToken: string;
  user: SessionUser;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [authenticated, setAuthenticated] = useState(() => Boolean(getAccessToken()));
  const [checking, setChecking] = useState(() => Boolean(getAccessToken()));

  useEffect(() => {
    const sync = () => setAuthenticated(Boolean(getAccessToken()));
    window.addEventListener("agentblade:auth-changed", sync);
    return () => window.removeEventListener("agentblade:auth-changed", sync);
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      setChecking(false);
      return;
    }
    api.get<{ user: SessionUser }>("/auth/me")
      .then(({ user }) => saveSession(getAccessToken(), user))
      .catch(() => clearSession())
      .finally(() => setChecking(false));
  }, []);

  if (checking) return <div className="auth-loading">Проверяем сессию…</div>;
  if (!authenticated) return <AuthPage onAuthenticated={() => setAuthenticated(true)} />;
  return <>{children}</>;
}

function AuthPage({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await api.post<AuthResponse>("/auth/login", {
        email,
        password,
      });
      saveSession(response.accessToken, response.user);
      onAuthenticated();
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : "Не удалось выполнить вход";
      try {
        const parsed = JSON.parse(raw) as { message?: string | string[] };
        setError(Array.isArray(parsed.message) ? parsed.message.join("; ") : parsed.message || raw);
      } catch {
        setError(raw);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span className="brand-mark" /><strong>AgentBlade</strong></div>
        <h1>Вход в ИИ-агента</h1>
        <p className="auth-subtitle">Проекты и настройки доступны только после авторизации.</p>
        <form onSubmit={submit} className="auth-form">
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
          <label>Пароль<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" minLength={8} required /></label>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button className="btn primary auth-submit" disabled={pending}>{pending ? "Подождите…" : "Войти"}</button>
        </form>
      </section>
    </main>
  );
}

export function CurrentUserBadge() {
  const user = getSessionUser();
  return (
    <div className="current-user">
      <span title={user?.email}>{user?.name || user?.email}</span>
      <button type="button" className="btn secondary" onClick={clearSession}>Выйти</button>
    </div>
  );
}
