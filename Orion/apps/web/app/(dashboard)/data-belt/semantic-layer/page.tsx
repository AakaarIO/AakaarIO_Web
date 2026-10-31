import { Suspense } from "react";

import { SemanticWorkspace } from "@/features/data-belt/components/semantic/semantic-workspace";

export default function Page() {
  return (
    <Suspense>
      <SemanticWorkspace />
    </Suspense>
  );
}
