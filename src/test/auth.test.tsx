import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const mockNavigate = vi.fn();
const mockGetUser = vi.fn();
const mockSignUp = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockUpdateUser = vi.fn();
const mockResend = vi.fn();
const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: Record<string, unknown>) => opts,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useNavigate: () => mockNavigate,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: (...args: unknown[]) => mockGetUser(...args),
      signUp: (...args: unknown[]) => mockSignUp(...args),
      signInWithPassword: (...args: unknown[]) => mockSignInWithPassword(...args),
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
      resend: (...args: unknown[]) => mockResend(...args),
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}));

import { Route } from "@/routes/auth";

const AuthPage = (Route as unknown as { component: () => JSX.Element }).component;

describe("AuthPage flows A, B, C", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNavigate.mockResolvedValue(undefined);
  });

  it("Flow A: fresh sign up with session navigates to /log", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockSignUp.mockResolvedValue({
      data: { session: { access_token: "tok" }, user: { id: "u1" } },
      error: null,
    });

    render(<AuthPage />);
    await waitFor(() => expect(screen.getByText("Create one")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Create one"));

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "StrongPass#99" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockToastSuccess).toHaveBeenCalledWith("Account created");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/log", replace: true });
  });

  it("Flow B: anonymous guest upgrade calls updateUser(email) then updateUser(password) when confirmed", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "anon-1", is_anonymous: true } },
    });
    mockUpdateUser
      .mockResolvedValueOnce({
        data: { user: { id: "anon-1", email_confirmed_at: "2026-12-18T18:00:00Z" } },
        error: null,
      })
      .mockResolvedValueOnce({ data: { user: { id: "anon-1" } }, error: null });

    render(<AuthPage />);
    await waitFor(() => expect(screen.getByText("Add email to guest profile")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Add email to guest profile"));

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "guest@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "StrongPass#99" } });
    fireEvent.click(screen.getByRole("button", { name: "Add email & password" }));

    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(2));
    expect(mockUpdateUser.mock.calls[0]?.[0]).toEqual({ email: "guest@example.com" });
    expect(mockUpdateUser.mock.calls[1]?.[0]).toEqual({ password: "StrongPass#99" });
    expect(mockToastSuccess).toHaveBeenCalledWith("Account created");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/log", replace: true });
  });

  it("Flow C: wrong password / unknown email maps Invalid login credentials to friendly error", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockSignInWithPassword.mockResolvedValue({
      data: { session: null },
      error: new Error("Invalid login credentials"),
    });

    render(<AuthPage />);
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "x@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "WrongPass#1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(mockToastError).toHaveBeenCalledWith("Wrong email or password"));
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
