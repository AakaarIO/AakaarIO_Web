'use client';

import FileExplorer from '@/components/common/FileExplorer';

export function BackendWorkspace({ backendFiles }) {
  return (
    <div className="flex-1 overflow-hidden">
    <FileExplorer files={backendFiles} />
  </div>
  );
}
