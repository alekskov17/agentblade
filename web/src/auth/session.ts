const TOKEN_KEY = "agentblade.accessToken";
const USER_KEY = "agentblade.user";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export function getAccessToken() {
  return window.localStorage.getItem(TOKEN_KEY) || "";
}

export function getSessionUser(): SessionUser | null {
  try {
    const value = window.localStorage.getItem(USER_KEY);
    return value ? JSON.parse(value) as SessionUser : null;
  } catch {
    return null;
  }
}

export function saveSession(accessToken: string, user: SessionUser) {
  window.localStorage.setItem(TOKEN_KEY, accessToken);
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event("agentblade:auth-changed"));
}

export function clearSession() {
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  window.dispatchEvent(new Event("agentblade:auth-changed"));
}
