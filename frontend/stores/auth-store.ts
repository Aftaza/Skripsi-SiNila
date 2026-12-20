import { create } from 'zustand';
import type { User } from '@/types/auth';

function setCookie(n: string, v: string, maxAge: number) {
  document.cookie = `${n}=${encodeURIComponent(v)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

function deleteCookie(n: string) {
  document.cookie = `${n}=; path=/; max-age=0`;
}

function getCookie(n: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${n}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

const AUTH_COOKIE_NAME = 'sinila_auth_token';

interface AuthStore {
  token: string | null;
  user: User | null;
  setAuth: (token: string, user: User) => void;
  clearAuth: () => void;
  initializeAuth: () => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  token: null,
  user: null,
  setAuth: (token, user) => {
    setCookie(AUTH_COOKIE_NAME, token, 604800);
    localStorage.setItem('sinila_user', JSON.stringify(user));
    set({ token, user });
  },
  clearAuth: () => {
    deleteCookie(AUTH_COOKIE_NAME);
    localStorage.removeItem('sinila_user');
    set({ token: null, user: null });
  },
  initializeAuth: () => {
    const token = getCookie(AUTH_COOKIE_NAME);
    const userJson = localStorage.getItem('sinila_user');

    if (token && userJson) {
      try {
        const user = JSON.parse(userJson) as User;
        set({ token, user });
      } catch {
        deleteCookie(AUTH_COOKIE_NAME);
        localStorage.removeItem('sinila_user');
        set({ token: null, user: null });
      }
    } else if (token || userJson) {
      deleteCookie(AUTH_COOKIE_NAME);
      localStorage.removeItem('sinila_user');
      set({ token: null, user: null });
    }
  },
}));
