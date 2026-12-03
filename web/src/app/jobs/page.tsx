import Link from "next/link";
import { Suspense } from "react";
import { getQueueState, listJobs } from "@svm/db";
import { Nav } from "@/components/nav";
import { Card, Note, Page, StatusPill } from "@/components/ui";
import { env } from "@/lib/server";

async function JobTable() {
  env();
  const [jobs, queue] = await Promise.all([listJobs(100), getQueueState()]);
  return (
    <>
      {queue.paused && <Note kind="warn">Queue paused: {queue.reason}. Resume from Settings.</Note>}
      <p className="text-xs text-foreground/60">The worker (`npm run worker`) must be running for jobs to progress. This page refreshes on reload; retry and bulk controls arrive in Milestone 6.</p>
      {jobs.length === 0 ? (
        <p className="text-sm text-foreground/60">No jobs yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-foreground/50">
              <tr>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Progress</th>
                <th className="py-2 pr-3">Cost</th>
                <th className="py-2 pr-3">Project</th>
                <th className="py-2 pr-3">Message / error</th>
                <th className="py-2">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/10">
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="py-2 pr-3 font-mono text-xs">{j.type}</td>
                  <td className="py-2 pr-3">
                    <StatusPill status={j.status} />
                  </td>
                  <td className="py-2 pr-3">{Math.round(j.progress * 100)}%</td>
                  <td className="py-2 pr-3">${Number(j.costUsd).toFixed(3)}</td>
                  <td className="py-2 pr-3">{j.projectId ? <Link href={`/projects/${j.projectId}`} className="underline">open</Link> : "—"}</td>
                  <td className="max-w-md truncate py-2 pr-3 text-xs text-foreground/70" title={j.error ?? j.message ?? ""}>
                    {j.error ?? j.message ?? ""}
                  </td>
                  <td className="py-2 text-xs text-foreground/60">{new Date(j.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function JobsPage() {
  return (
    <>
      <Nav />
      <Page title="Queue">
        <Card>
          <Suspense fallback={<p className="text-sm text-foreground/60">Loading…</p>}>
            <JobTable />
          </Suspense>
        </Card>
      </Page>
    </>
  );
}
