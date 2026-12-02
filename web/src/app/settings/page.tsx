import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { CapabilityList } from "@/components/capabilities";
import { Card, Page } from "@/components/ui";
import { settingsView } from "@/lib/actions";
import { SettingsForm } from "./form";

async function Settings() {
  const v = await settingsView();
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title="Spend caps">
        <SettingsForm spend={v.spend} queue={v.queueState} spentTodayUsd={v.spentTodayUsd} />
      </Card>
      <Card title="Configured services">
        <CapabilityList caps={v.capabilities} />
        <p className="mt-3 text-xs text-foreground/60">Keys live in .env / .env.local at the repo root. Restart the web app and the worker after changing them.</p>
      </Card>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <>
      <Nav />
      <Page title="Settings">
        <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
          <Settings />
        </Suspense>
      </Page>
    </>
  );
}
