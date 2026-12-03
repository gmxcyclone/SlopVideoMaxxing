import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { Note, Page } from "@/components/ui";
import { getProjectView } from "@/lib/actions";
import { env } from "@/lib/server";
import { Workspace } from "./workspace";

async function Loader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  env();
  const r = await getProjectView(id);
  if (!r.ok) {
    if (/not found/i.test(r.error)) notFound();
    return <Note kind="error">{r.error}</Note>;
  }
  return <Workspace initial={r.data} />;
}

export default function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  return (
    <>
      <Nav />
      <Page title="Project">
        <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
          <Loader params={params} />
        </Suspense>
      </Page>
    </>
  );
}
