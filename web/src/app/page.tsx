import Link from "next/link";
import { Suspense } from "react";
import { listProfiles, listProjects } from "@svm/db";
import { Nav } from "@/components/nav";
import { CapabilityList } from "@/components/capabilities";
import { Card, Page, StatusPill, btn } from "@/components/ui";
import { capabilities, env } from "@/lib/server";

async function Dashboard() {
  env();
  const [profiles, projects] = await Promise.all([listProfiles(), listProjects(8)]);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title="What is configured">
        <CapabilityList caps={capabilities()} />
      </Card>
      <div className="flex flex-col gap-6">
        <Card title="Start">
          <p className="text-sm text-foreground/70">
            {profiles.length === 0 ? "No style profiles yet. Create the demo profile, then make a video from it." : `${profiles.length} style profile${profiles.length === 1 ? "" : "s"}.`}
          </p>
          <div className="mt-3 flex gap-2">
            <Link href="/create" className={btn}>
              Create a video
            </Link>
            <Link href="/profiles" className="rounded-full border border-foreground/20 px-4 py-2 text-sm font-medium hover:bg-foreground/5">
              Styles
            </Link>
          </div>
        </Card>
        <Card title="Recent projects">
          {projects.length === 0 ? (
            <p className="text-sm text-foreground/60">Nothing yet.</p>
          ) : (
            <ul className="divide-y divide-foreground/10">
              {projects.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2 text-sm">
                  <Link href={`/projects/${p.id}`} className="hover:underline">
                    {p.title}
                  </Link>
                  <span className="flex items-center gap-3 text-xs text-foreground/60">
                    ${Number(p.costUsd).toFixed(2)} <StatusPill status={p.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <Nav />
      <Page title="Studio">
        <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
          <Dashboard />
        </Suspense>
      </Page>
    </>
  );
}
