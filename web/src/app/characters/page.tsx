import { Suspense } from "react";
import { listProfiles, listProjects } from "@svm/db";
import { Nav } from "@/components/nav";
import { Page } from "@/components/ui";
import { capabilities, env } from "@/lib/server";
import { catalogue } from "@/lib/character-actions";
import { Catalogue } from "./catalogue";

async function Loader() {
  env();
  const [cards, profiles, projects] = await Promise.all([catalogue(), listProfiles(), listProjects(30)]);
  return (
    <Catalogue
      initial={cards}
      profiles={profiles.map((p) => ({ id: p.id, name: p.name }))}
      projects={projects.map((p) => ({ id: p.id, title: p.title }))}
      llm={capabilities().llm}
    />
  );
}

export default function CharactersPage() {
  return (
    <>
      <Nav />
      <Page title="Characters">
        <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
          <Loader />
        </Suspense>
      </Page>
    </>
  );
}
