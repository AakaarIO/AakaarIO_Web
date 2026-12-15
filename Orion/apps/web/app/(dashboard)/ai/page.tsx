import { Suspense } from "react";

import { NovaWorkspace } from "@/features/nova/components/nova-workspace";

export default function AIPage() {
  return (
    <Suspense>
      <NovaWorkspace />
    </Suspense>
  );
}
