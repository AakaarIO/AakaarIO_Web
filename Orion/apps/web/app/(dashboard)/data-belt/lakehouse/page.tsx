import { Suspense } from "react";

import { LakehouseWorkspace } from "@/features/data-belt/components/lakehouse/lakehouse-workspace";

export default function Page() {
  return (
    <Suspense>
      <LakehouseWorkspace />
    </Suspense>
  );
}
