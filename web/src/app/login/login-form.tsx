"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

const initialState: LoginState = { error: null };

export function LoginForm() {
  const [state, formAction, pending] = useActionState(login, initialState);

  return (
    <form action={formAction} className="flex w-full flex-col gap-3">
      <label htmlFor="key" className="text-sm font-medium text-foreground/70">
        Access key
      </label>
      <input
        id="key"
        name="key"
        type="password"
        autoComplete="current-password"
        autoFocus
        required
        className="rounded-xl border border-foreground/15 bg-transparent px-4 py-3 outline-none focus:border-fuchsia-500"
      />
      {state.error && (
        <p role="alert" className="text-sm text-red-500">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="mt-2 rounded-full bg-foreground px-6 py-3 font-medium text-background transition-opacity hover:opacity-85 disabled:opacity-50"
      >
        {pending ? "Checking…" : "Log in"}
      </button>
    </form>
  );
}
