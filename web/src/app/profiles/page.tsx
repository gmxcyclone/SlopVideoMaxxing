import Link from "next/link";
import { Suspense } from "react";
import { listProfiles } from "@svm/db";
import { Nav } from "@/components/nav";
import { Card, Page, btn } from "@/components/ui";
import { createDemoProfile, createFactsProfile, createMapFactsProfile } from "@/lib/actions";
import { env } from "@/lib/server";

async function ProfileList() {
  env();
  const profiles = await listProfiles();
  if (!profiles.length) return <p className="text-sm text-foreground/60">No style profiles yet. Milestone 5 adds extraction from reference videos; for now start from the demo profile.</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {profiles.map((p) => (
        <li key={p.id}>
          <Link href={`/profiles/${p.id}`} className="block rounded-2xl border border-foreground/10 p-4 hover:bg-foreground/5">
            <div className="font-medium">{p.name}</div>
            <div className="mt-1 text-xs text-foreground/60">
              renderer: {p.renderer} · {p.profile.structure.lengthS.min}–{p.profile.structure.lengthS.max} s · {p.profile.structure.language}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function ProfilesPage() {
  return (
    <>
      <Nav />
      <Page
        title="Style profiles"
        aside={
          <div className="flex gap-2">
            <form action={createDemoProfile}>
              <button type="submit" className={btn}>
                Create demo profile
              </button>
            </form>
            <form action={createFactsProfile}>
              <button type="submit" className={btn}>
                Create fact-video profile
              </button>
            </form>
            <form action={createMapFactsProfile}>
              <button type="submit" className={btn}>
                Create map-facts profile (free)
              </button>
            </form>
          </div>
        }
      >
        <Card>
          <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
            <ProfileList />
          </Suspense>
        </Card>
      </Page>
    </>
  );
}
