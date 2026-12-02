"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_MAX_AGE, accessKey, safeEqual, sessionToken } from "@/lib/auth";

export type LoginState = { error: string | null };

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const expected = accessKey();
  if (!expected) {
    return { error: "Login is not configured: SITE_ACCESS_KEY is not set on the server." };
  }

  const submitted = String(formData.get("key") ?? "").trim();
  const [a, b] = await Promise.all([sessionToken(submitted), sessionToken(expected)]);
  if (!submitted || !safeEqual(a, b)) {
    // Small delay to slow down guessing.
    await new Promise((r) => setTimeout(r, 750));
    return { error: "Invalid access key." };
  }

  (await cookies()).set(SESSION_COOKIE, b, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
