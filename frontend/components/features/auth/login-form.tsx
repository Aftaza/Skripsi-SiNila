'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Mail, Lock } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { Button, Input } from '@/components/ui';

const schema = z.object({
  email: z.string().email('Format email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
});

type FormData = z.infer<typeof schema>;

export function LoginForm() {
  const { login } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  async function onSubmit(data: FormData) {
    setServerError(null);
    try {
      await login(data.email, data.password);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setServerError(
        msg.toLowerCase().includes('invalid') || msg.toLowerCase().includes('unauthorized')
          ? 'Email atau password salah'
          : 'Gagal terhubung ke server. Coba lagi.'
      );
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5">
      {serverError && (
        <div className="rounded-lg bg-danger-light p-3 text-sm text-danger dark:bg-red-900/30" role="alert">
          {serverError}
        </div>
      )}

      <Input
        label="Email"
        type="email"
        placeholder="operator@sinila.io"
        icon={<Mail className="h-4 w-4" />}
        error={errors.email?.message}
        autoComplete="email"
        aria-invalid={!!errors.email}
        {...register('email')}
      />

      <Input
        label="Password"
        type="password"
        placeholder="Masukkan password"
        icon={<Lock className="h-4 w-4" />}
        error={errors.password?.message}
        autoComplete="current-password"
        aria-invalid={!!errors.password}
        {...register('password')}
      />

      <Button
        type="submit"
        size="lg"
        isLoading={isSubmitting}
        className="mt-2 w-full"
      >
        {isSubmitting ? 'Masuk...' : 'Masuk'}
      </Button>
    </form>
  );
}
