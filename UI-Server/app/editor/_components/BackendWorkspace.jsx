'use client';

import FileExplorer from '@/components/common/FileExplorer';

export function BackendWorkspace({ backendFiles }) {
  return (
    <div className="flex-1 overflow-hidden" ref={(el) => {
    if (el) {
      const handleMessage = (e) => {
        if (e.data?.type === 'DOWNLOAD_ZIP') {
          const link = document.createElement('a');
          link.href = 'data:application/zip;base64,' + e.data.data;
          link.download = e.data.filename;
          link.click();
        }
      };
      window.addEventListener('message', handleMessage);
      return () => window.removeEventListener('message', handleMessage);
    }
  }}>
    <FileExplorer files={backendFiles} />
  </div>
  );
}
