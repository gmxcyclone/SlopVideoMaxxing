import { Nav } from "@/components/nav";
import { Page } from "@/components/ui";
import { ManualForm } from "./form";

export default function NewCharacterPage() {
  return (
    <>
      <Nav />
      <Page title="New character from JSON">
        <ManualForm />
      </Page>
    </>
  );
}
