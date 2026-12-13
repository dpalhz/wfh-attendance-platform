import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, CalendarDays, KeyRound } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ApiError, errorMessage } from "../api/http";
import { Brand, ErrorNotice, Field, PasswordField } from "../ui/components";
import { useAuth } from "./session";

const loginSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "Isi username atau email.")
    .max(254, "Gunakan maksimal 254 karakter."),
  password: z.string().min(1, "Isi password."),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Isi password saat ini."),
    newPassword: z.string().min(1, "Isi password baru."),
    confirmation: z.string().min(1, "Ulangi password baru."),
  })
  .refine((data) => data.newPassword === data.confirmation, {
    path: ["confirmation"],
    message: "Konfirmasi password belum cocok.",
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ["newPassword"],
    message: "Gunakan password yang berbeda.",
  });

export function LoginPage() {
  const { state, signIn } = useAuth();
  const passwordChanged =
    state.phase === "signed-out" && state.reason === "password-changed";
  const [error, setError] = useState<string>();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
  });

  const submit = handleSubmit(async ({ username, password }) => {
    setError(undefined);
    try {
      await signIn(username, password);
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 401
          ? "Username, email, atau password salah."
          : errorMessage(
              failure,
              "Gagal masuk. Periksa data akun lalu coba lagi.",
            ),
      );
    }
  });

  return (
    <main className="login-page">
      <section className="login-brand-panel" aria-label="WFH Attendance">
        <Brand />
        <div className="login-art" aria-hidden="true">
          <span className="art-orbit orbit-outer" />
          <span className="art-orbit orbit-inner" />
          <span className="art-icon">
            <CalendarDays size={84} strokeWidth={1.1} />
          </span>
        </div>
        <p>Portal absensi kerja dari rumah</p>
      </section>
      <section className="login-content">
        <div className="login-form-wrap">
          <div className="section-heading">
            <h1>Masuk ke akun</h1>
            <p>Gunakan username atau email dan password akun kamu.</p>
          </div>
          {passwordChanged && (
            <p className="notice notice-success" role="status">
              Password berhasil diubah. Silakan masuk kembali.
            </p>
          )}
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <form className="form-stack" noValidate onSubmit={submit}>
            <Field
              id="username"
              label="Username / Email"
              error={errors.username?.message}
            >
              <input
                id="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Masukkan username atau email"
                aria-invalid={errors.username ? true : undefined}
                aria-describedby={
                  errors.username ? "username-error" : undefined
                }
                {...register("username")}
              />
            </Field>
            <PasswordField
              id="password"
              label="Password"
              error={errors.password?.message}
              input={{
                ...register("password"),
                autoComplete: "current-password",
                placeholder: "Masukkan password",
              }}
            />
            <button
              type="submit"
              disabled={isSubmitting}
              className="button button-primary login-submit"
            >
              {isSubmitting ? "Sedang masuk…" : "Masuk"}{" "}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}

export function ChangePasswordPage() {
  const { state, request, clearSession } = useAuth();
  const [error, setError] = useState<string>();
  const isRequired =
    state.phase === "signed-in" && state.user.mustChangePassword;
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
  });

  const submit = handleSubmit(async ({ currentPassword, newPassword }) => {
    setError(undefined);
    try {
      await request<void>("/auth/password", {
        method: "PATCH",
        body: { currentPassword, newPassword },
      });
      clearSession("password-changed");
    } catch (failure) {
      const message =
        failure instanceof ApiError && failure.status === 401
          ? "Password saat ini salah atau sesi telah berakhir."
          : failure instanceof ApiError && failure.status === 400
            ? "Password baru belum memenuhi aturan panjang password."
            : errorMessage(failure, "Gagal mengganti password.");
      setError(message);
    }
  });

  return (
    <div className="page narrow-page">
      <div className="section-heading">
        <h1>Ganti password</h1>
        <p>
          {isRequired
            ? "Ganti password sementara untuk melanjutkan."
            : "Setelah menyimpan, masuk kembali dengan password baru."}
        </p>
      </div>
      <div className="panel form-panel">
        <span className="feature-icon" aria-hidden="true">
          <KeyRound size={22} />
        </span>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <form className="form-stack" noValidate onSubmit={submit}>
          <PasswordField
            id="current-password"
            label="Password saat ini"
            error={errors.currentPassword?.message}
            input={{
              ...register("currentPassword"),
              autoComplete: "current-password",
            }}
          />
          <PasswordField
            id="new-password"
            label="Password baru"
            error={errors.newPassword?.message}
            input={{ ...register("newPassword"), autoComplete: "new-password" }}
          />
          <PasswordField
            id="password-confirmation"
            label="Konfirmasi password baru"
            error={errors.confirmation?.message}
            input={{
              ...register("confirmation"),
              autoComplete: "new-password",
            }}
          />
          <div className="form-actions">
            <button
              className="button button-primary"
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Menyimpan…" : "Simpan password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
