import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError, type ApiOptions } from "../api/http";

export interface SessionUser {
  userId: string;
  employeeId?: string;
  role: "ADMIN" | "EMPLOYEE";
  mustChangePassword: boolean;
}

interface Session {
  accessToken: string;
  user: SessionUser;
}

type SignOutReason = "password-changed";

type SessionState =
  | { phase: "checking" | "unavailable" }
  | { phase: "signed-out"; reason?: SignOutReason }
  | { phase: "signed-in"; user: SessionUser };

export type AuthenticatedApiRequest = <T>(
  path: string,
  options?: Omit<ApiOptions, "token">,
) => Promise<T>;

interface AuthContextValue {
  state: SessionState;
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  clearSession: (reason?: SignOutReason) => void;
  retrySession: () => void;
  request: AuthenticatedApiRequest;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function destination(user: SessionUser): string {
  if (user.mustChangePassword) return "/change-password";
  return user.role === "ADMIN" ? "/admin/dashboard" : "/employee/attendance";
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SessionState>({ phase: "checking" });
  const session = useRef<Session | null>(null);
  const generation = useRef(0);
  const refreshing = useRef<Promise<Session | null> | null>(null);
  const signingOut = useRef(false);

  const clearSession = useCallback(
    (reason?: SignOutReason) => {
      generation.current += 1;
      session.current = null;
      queryClient.clear();
      setState({ phase: "signed-out", reason });
    },
    [queryClient],
  );

  const refresh = useCallback((): Promise<Session | null> => {
    if (signingOut.current) return Promise.resolve(null);
    if (refreshing.current) return refreshing.current;
    const originalGeneration = generation.current;
    const operation = api<Session>("/auth/refresh", { method: "POST" })
      .then((result) => {
        if (generation.current !== originalGeneration || signingOut.current)
          return null;
        session.current = result;
        setState({ phase: "signed-in", user: result.user });
        return result;
      })
      .catch((error: unknown) => {
        if (generation.current !== originalGeneration || signingOut.current)
          return null;
        if (error instanceof ApiError && error.status === 401) {
          clearSession();
          return null;
        }
        throw error;
      })
      .finally(() => {
        refreshing.current = null;
      });
    refreshing.current = operation;
    return operation;
  }, [clearSession]);

  const restore = useCallback(() => {
    return refresh().catch(() => {
      setState({ phase: "unavailable" });
    });
  }, [refresh]);

  useEffect(() => {
    void restore();
  }, [restore]);

  function retrySession() {
    setState({ phase: "checking" });
    void restore();
  }

  async function signIn(username: string, password: string) {
    const result = await api<Session>("/auth/login", {
      method: "POST",
      body: { username, password },
    });
    generation.current += 1;
    session.current = result;
    queryClient.clear();
    setState({ phase: "signed-in", user: result.user });
  }

  async function signOut() {
    signingOut.current = true;
    try {
      await refreshing.current?.catch(() => null);
      await api<void>("/auth/logout", { method: "POST" });
      clearSession();
    } finally {
      signingOut.current = false;
    }
  }

  const request = useCallback(
    async <T,>(
      path: string,
      options: Omit<ApiOptions, "token"> = {},
    ): Promise<T> => {
      const initial = session.current;
      if (!initial) throw new ApiError(401);
      const originalGeneration = generation.current;
      try {
        return await api<T>(path, { ...options, token: initial.accessToken });
      } catch (error) {
        if (
          !(error instanceof ApiError) ||
          error.status !== 401 ||
          options.signal?.aborted ||
          generation.current !== originalGeneration ||
          signingOut.current
        ) {
          throw error;
        }
        const current = session.current;
        const renewed =
          current && current.accessToken !== initial.accessToken
            ? current
            : await refresh();
        if (
          !renewed ||
          generation.current !== originalGeneration ||
          options.signal?.aborted
        ) {
          throw error;
        }
        return api<T>(path, { ...options, token: renewed.accessToken });
      }
    },
    [refresh],
  );

  return (
    <AuthContext.Provider
      value={{ state, signIn, signOut, clearSession, retrySession, request }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("SessionProvider is required");
  return value;
}
