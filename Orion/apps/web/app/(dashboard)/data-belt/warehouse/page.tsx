import { Suspense } from "react";

import { WarehouseWorkspace } from "@/features/data-belt/components/warehouse/warehouse-workspace";

export default function Page() {
  return (
    <Suspense>
      <WarehouseWorkspace />
    </Suspense>
  );
}
