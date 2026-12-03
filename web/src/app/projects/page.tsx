import Link from "next/link";
import { Suspense } from "react";
import { listProjects } from "@svm/db";
import { Nav } from "@/components/nav";
import { Card, Page, StatusPill, btn } from "@/components/ui";
import { env } from "@/lib/server";

async function ProjectList() {
  env();
  const projects = await listProjects(100);
  if (!projects.length) return <p className="text-sm text-foreground/60">No projects yet.</p>;
  return (
    <ul className="divide-y divide-foreground/10">
      {projects.map((p) => (
        <li key={p.id} className="flex items-center justify-between py-3 text-sm">
          <div>
            <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
              {p.title}
            </Link>
            <div className="text-xs text-foreground/60">{p.topic}</div>
          </div>
          <span className="flex items-center gap-3 text-xs text-foreground/60">
            ${Number(p.costUsd).toFixed(2)} <StatusPill status={p.status} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function ProjectsPage() {
  return (
    <>
      <Nav />
      <Page
        title="Projects"
        aside={
          <Link href="/create" className={btn}>
            New
          </Link>
        }
      >
        <Card>
          <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
            <ProjectList />
          </Suspense>
        </Card>
      </Page>
    </>
  );
}
