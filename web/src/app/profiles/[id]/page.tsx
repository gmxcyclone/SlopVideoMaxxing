import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getProfile } from "@svm/db";
import { Nav } from "@/components/nav";
import { Page } from "@/components/ui";
import { env } from "@/lib/server";
import { ProfileEditor } from "./editor";

async function Profile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  env();
  const profile = await getProfile(id);
  if (!profile) notFound();
  return <ProfileEditor id={profile.id} name={profile.name} profileJson={JSON.stringify(profile.profile, null, 2)} referenceVideoUrl={profile.referenceVideoUrl ?? ""} />;
}

export default function ProfilePage({ params }: PageProps<"/profiles/[id]">) {
  return (
    <>
      <Nav />
      <Page title="Style profile">
        <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
          <Profile params={params} />
        </Suspense>
      </Page>
    </>
  );
}
