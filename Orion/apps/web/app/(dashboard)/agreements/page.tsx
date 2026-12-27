import { Suspense } from "react";

import { AgreementsWorkspace } from "@/features/agreements/components/agreements-workspace";

export const dynamic = "force-dynamic";

export default function AgreementsPage() {
  return (
    <Suspense>
      <AgreementsWorkspace />
    </Suspense>
  );
}
