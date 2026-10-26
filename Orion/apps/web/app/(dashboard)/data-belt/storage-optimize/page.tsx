import { Suspense } from "react";

import { StorageWorkspace } from "@/features/data-belt/components/storage/storage-workspace";

export default function Page() {
  return (
    <Suspense>
      <StorageWorkspace />
    </Suspense>
  );
}
