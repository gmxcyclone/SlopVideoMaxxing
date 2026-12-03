import { Suspense } from "react";
import { listProfiles } from "@svm/db";
import { Nav } from "@/components/nav";
import { Note, Page } from "@/components/ui";
import { capabilities, env } from "@/lib/server";
import { catalogue } from "@/lib/character-actions";
import { CreateWizard } from "./wizard";

async function Wizard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const profileId = typeof sp.profile === "string" ? sp.profile : undefined;
  const cast = typeof sp.cast === "string" ? sp.cast.split(",").filter(Boolean) : [];
  env();
  const [profiles, characters] = await Promise.all([listProfiles(), catalogue()]);
  const caps = capabilities();
  if (!profiles.length) return <Note kind="warn">No style profiles yet. Create the demo profile on the Styles page first.</Note>;
  return (
    <CreateWizard
      profiles={profiles.map((p) => ({ id: p.id, name: p.name, renderer: p.renderer }))}
      characters={characters.map((c) => ({ id: c.id, name: c.name, snapshotUrl: c.snapshotUrl, age: c.character.look.age }))}
      initialProfileId={profileId}
      initialCast={cast}
      llm={caps.llm}
    />
  );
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
