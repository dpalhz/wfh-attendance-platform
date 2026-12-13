import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ApiError, errorMessage } from "../api/http";
import { useAuth } from "../auth/session";
import { ErrorNotice, Field, Modal } from "../ui/components";
import type { Credentials, Employee, EmployeeFields } from "./types";

const employeeSchema = z.object({
  employeeNumber: z
    .string()
    .trim()
    .min(1, "Isi NIK.")
    .max(64, "Gunakan maksimal 64 karakter."),
  fullName: z
    .string()
    .trim()
    .min(1, "Isi nama lengkap.")
    .max(160, "Gunakan maksimal 160 karakter."),
  email: z
    .string()
    .trim()
    .max(254)
    .refine(
      (email) => z.email().safeParse(email).success,
      "Masukkan alamat email yang valid.",
    ),
});

function saveError(error: unknown) {
  if (error instanceof ApiError && error.status === 409) {
    return "NIK atau email sudah dipakai, atau permintaan ini sudah diproses.";
  }
  return errorMessage(error, "Perubahan belum bisa disimpan. Coba lagi.");
}

export function EmployeeFormDialog({
  employee,
  onClose,
  onSaved,
}: {
  employee?: Employee;
  onClose: () => void;
  onSaved: (credentials?: Credentials) => void;
}) {
  const { request } = useAuth();
  const [error, setError] = useState<string>();
  const pending = useRef<{ id: string; payload: string } | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EmployeeFields>({
    resolver: zodResolver(employeeSchema),
    defaultValues: {
      employeeNumber: employee?.employeeNumber ?? "",
      fullName: employee?.fullName ?? "",
      email: employee?.email ?? "",
    },
  });
  async function save(body: EmployeeFields) {
    setError(undefined);
    try {
      if (employee) {
        await request<Employee>(`/employees/${employee.employeeId}`, {
          method: "PATCH",
          body,
        });
        onSaved();
        return;
      }
      const payload = JSON.stringify(body);
      if (pending.current?.payload !== payload) {
        pending.current = { id: crypto.randomUUID(), payload };
      }
      const result = await request<{
        employee: Employee;
        credentials: Credentials;
      }>("/employees", {
        method: "POST",
        body,
        headers: { "Idempotency-Key": pending.current.id },
      });
      onSaved(result.credentials);
    } catch (failure) {
      setError(saveError(failure));
    }
  }

  return (
    <Modal
      title={employee ? "Edit karyawan" : "Tambah karyawan"}
      description={
        employee
          ? "Perbarui profil dan informasi kontak karyawan."
          : "Akun login dibuat otomatis setelah data disimpan."
      }
      busy={isSubmitting}
      onClose={onClose}
    >
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <form
        className="form-stack"
        noValidate
        onSubmit={(event) => void handleSubmit(save)(event)}
      >
        <Field
          id="employee-number"
          label="NIK"
          error={errors.employeeNumber?.message}
        >
          <input
            id="employee-number"
            placeholder="Masukkan NIK"
            {...register("employeeNumber")}
            aria-invalid={errors.employeeNumber ? true : undefined}
            aria-describedby={
              errors.employeeNumber ? "employee-number-error" : undefined
            }
          />
        </Field>
        <Field
          id="employee-name"
          label="Nama lengkap"
          error={errors.fullName?.message}
        >
          <input
            id="employee-name"
            placeholder="Masukkan nama lengkap"
            {...register("fullName")}
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={
              errors.fullName ? "employee-name-error" : undefined
            }
          />
        </Field>
        <Field id="employee-email" label="Email" error={errors.email?.message}>
          <input
            id="employee-email"
            type="email"
            placeholder="nama@perusahaan.com"
            {...register("email")}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "employee-email-error" : undefined}
          />
        </Field>
        <div className="form-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Batal
          </button>
          <button
            className="button button-primary"
            type="submit"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? "Menyimpan…"
              : employee
                ? "Simpan perubahan"
                : "Buat akun"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function EmployeeActionDialog({
  employee,
  action,
  onClose,
  onDone,
}: {
  employee: Employee;
  action: "delete" | "reset";
  onClose: () => void;
  onDone: (credentials?: Credentials) => void;
}) {
  const { request } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const deleting = action === "delete";
  const title = deleting ? "Nonaktifkan karyawan?" : "Reset password?";

  async function confirm() {
    setBusy(true);
    setError(undefined);
    try {
      const path = `/employees/${employee.employeeId}`;
      if (deleting) {
        await request<void>(path, { method: "DELETE" });
        onDone();
      } else {
        const result = await request<{ credentials: Credentials }>(
          `${path}/reset-password`,
          { method: "PATCH" },
        );
        onDone(result.credentials);
      }
    } catch (failure) {
      setError(
        errorMessage(
          failure,
          deleting
            ? "Gagal menonaktifkan karyawan."
            : "Gagal mereset password.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} busy={busy} onClose={onClose}>
      <p className="modal-copy">
        {deleting ? (
          <>
            Akun <strong>{employee.fullName}</strong> akan dinonaktifkan.
            Histori absensinya tetap tersimpan.
          </>
        ) : (
          <>
            Buat password sementara baru untuk{" "}
            <strong>{employee.fullName}</strong>. Sesi yang aktif akan berakhir.
          </>
        )}
      </p>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className="form-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={onClose}
          disabled={busy}
        >
          Batal
        </button>
        <button
          className={`button ${deleting ? "button-danger" : "button-primary"}`}
          type="button"
          onClick={() => void confirm()}
          disabled={busy}
        >
          {busy ? "Memproses…" : deleting ? "Nonaktifkan" : "Reset password"}
        </button>
      </div>
    </Modal>
  );
}

function CopyField({
  id,
  label,
  value,
}: {
  id: string;
  label: string;
  value: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "selected">(
    "idle",
  );
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch {
      field.current?.focus();
      field.current?.select();
      setCopyState("selected");
    }
  }
  return (
    <Field id={id} label={label}>
      <div className="copy-field">
        <input id={id} className="mono" ref={field} value={value} readOnly />
        <button
          type="button"
          className="button button-secondary"
          aria-label={`Salin ${label.toLowerCase()}`}
          onClick={() => void copy()}
        >
          {copyState === "copied" ? <Check size={17} /> : <Copy size={17} />}
          {copyState === "copied" ? "Tersalin" : "Salin"}
        </button>
      </div>
      {copyState !== "idle" && (
        <p className="field-hint" role="status">
          {copyState === "copied"
            ? `${label} tersalin.`
            : "Teks dipilih. Gunakan Ctrl+C atau ⌘C untuk menyalin."}
        </p>
      )}
    </Field>
  );
}

export function CredentialsDialog({
  credentials,
  onClose,
}: {
  credentials: Credentials;
  onClose: () => void;
}) {
  return (
    <Modal
      title="Kredensial akun"
      description="Salin sebelum menutup dialog. Bagikan hanya kepada karyawan yang bersangkutan."
      onClose={onClose}
    >
      <div className="form-stack credential-fields">
        <CopyField
          id="credential-username"
          label="Username"
          value={credentials.username}
        />
        {credentials.email && (
          <CopyField
            id="credential-email"
            label="Email"
            value={credentials.email}
          />
        )}
        <CopyField
          id="credential-password"
          label="Password sementara"
          value={credentials.temporaryPassword}
        />
      </div>
      <div className="form-actions">
        <button
          className="button button-primary"
          type="button"
          onClick={onClose}
        >
          Selesai
        </button>
      </div>
    </Modal>
  );
}
