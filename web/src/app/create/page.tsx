import { Suspense } from "react";
import { listProfiles } from "@svm/db";
import { Nav } from "@/components/nav";
import { Note, Page } from "@/components/ui";
import { capabilities, env } from "@/lib/server";
import { CreateWizard } from "./wizard";

async function Wizard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const profileId = typeof sp.profile === "string" ? sp.profile : undefined;
  env();
  const profiles = await listProfiles();
  const caps = capabilities();
  if (!profiles.length) return <Note kind="warn">No style profiles yet. Create the demo profile on the Styles page first.</Note>;
  return <CreateWizard profiles={profiles.map((p) => ({ id: p.id, name: p.name, renderer: p.renderer }))} initialProfileId={profileId} llm={caps.llm} />;
}

export default function CreatePage({ searchParams }: PageProps<"/create">) {
  return (
    <>
      <Nav />
      <Page title="Create a video">
        <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
          <Wizard searchParams={searchParams} />
        </Suspense>
      </Page>
    </>
  );
}
