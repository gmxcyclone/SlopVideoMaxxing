import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Log in · SlopVideoMaxxing",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center px-6">
      <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-foreground/10 p-8">
        <h1 className="text-2xl font-bold tracking-tight">
          SlopVideo<span className="text-fuchsia-500">Maxxing</span>
        </h1>
        <p className="mt-2 mb-8 text-center text-sm text-foreground/60">
          This site is private. Enter the access key to continue.
        </p>
        <LoginForm />
      </div>
    </main>
  );
}
