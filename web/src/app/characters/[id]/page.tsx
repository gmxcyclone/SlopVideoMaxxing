import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { Note, Page } from "@/components/ui";
import { capabilities, env } from "@/lib/server";
import { characterView } from "@/lib/character-actions";
import { CharacterStudio } from "./studio";

async function Loader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  env();
  const r = await characterView(id);
  if (!r.ok) {
    if (/not found/i.test(r.error)) notFound();
    return <Note kind="error">{r.error}</Note>;
  }
  return <CharacterStudio initial={r.data.character} llm={capabilities().llm} />;
}

export default function CharacterPage({ params }: PageProps<"/characters/[id]">) {
  return (
    <>
      <Nav />
      <Page title="Character">
        <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
          <Loader params={params} />
        </Suspense>
      </Page>
    </>
  );
}
