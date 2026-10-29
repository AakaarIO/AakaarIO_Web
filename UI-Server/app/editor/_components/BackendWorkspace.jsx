'use client';

import { listenForZipDownload } from '@/lib/zipDownload';
import FileExplorer from '@/components/common/FileExplorer';

export function BackendWorkspace({ backendFiles }) {
  return (
    <div className="flex-1 overflow-hidden" ref={(el) => (el ? listenForZipDownload(el) : undefined)}>
    <FileExplorer files={backendFiles} />
  </div>
  );
}
