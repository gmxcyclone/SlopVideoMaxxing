import Link from "next/link";
import { logout } from "@/app/login/actions";

const links = [
  { href: "/", label: "Home" },
  { href: "/profiles", label: "Styles" },
  { href: "/characters", label: "Characters" },
  { href: "/create", label: "Create" },
  { href: "/projects", label: "Projects" },
  { href: "/jobs", label: "Queue" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  return (
    <nav className="flex w-full items-center justify-between border-b border-foreground/10 px-6 py-3">
      <div className="flex items-center gap-5">
        <Link href="/" className="font-bold tracking-tight">
          SlopVideo<span className="text-fuchsia-500">Maxxing</span>
        </Link>
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="text-sm text-foreground/70 hover:text-foreground">
            {l.label}
          </Link>
        ))}
      </div>
      <form action={logout}>
        <button type="submit" className="rounded-full border border-foreground/15 px-3 py-1 text-xs text-foreground/70 hover:bg-foreground/5">
          Log out
        </button>
      </form>
    </nav>
  );
}
