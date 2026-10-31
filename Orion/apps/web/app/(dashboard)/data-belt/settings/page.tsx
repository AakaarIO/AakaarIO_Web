import { Suspense } from "react";

import { SettingsWorkspace } from "@/features/data-belt/components/settings/settings-workspace";

export default function Page() {
  return (
    <Suspense>
      <SettingsWorkspace />
    </Suspense>
  );
}
