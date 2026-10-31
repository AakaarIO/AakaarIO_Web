import { Suspense } from "react";

import { SchemaRegistryWorkspace } from "@/features/data-belt/components/schema/schema-registry-workspace";

export default function Page() {
  return (
    <Suspense>
      <SchemaRegistryWorkspace />
    </Suspense>
  );
}
