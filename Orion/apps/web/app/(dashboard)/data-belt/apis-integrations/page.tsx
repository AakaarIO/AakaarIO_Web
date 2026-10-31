import { Suspense } from "react";

import { IntegrationsWorkspace } from "@/features/data-belt/components/integrations/integrations-workspace";

export default function Page() {
  return (
    <Suspense>
      <IntegrationsWorkspace />
    </Suspense>
  );
}
