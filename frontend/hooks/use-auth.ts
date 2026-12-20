'use client';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth-store';
import { api } from '@/lib/api';

export function useAuth() {
  const router = useRouter();
  const { token, user, setAuth, clearAuth, initializeAuth } = useAuthStore();

  async function login(email: string, password: string): Promise<void> {
    const { token: t, user: u } = await api.auth.login(email, password);
    setAuth(t, u);
    router.push('/');
  }

  function logout() {
    clearAuth();
    router.push('/login');
  }

  return { token, user, login, logout, initializeAuth, isAuthenticated: !!token };
}
