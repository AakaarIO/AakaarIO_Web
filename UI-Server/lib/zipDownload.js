// lib/zipDownload.js
// "Download all" from the generated-files explorer (components/common/FileExplorer.jsx).
// The explorer runs in a sandboxed iframe (origin "null"), so the origin can't
// identify it. Accept a DOWNLOAD_ZIP message only from that iframe's own
// window (security review F19): any other frame or window could otherwise
// make this page download a file of its choosing.

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function safeName(name) {
  const base = String(name || 'project').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 80) || 'project';
  return base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
}

// Listens on window for the explorer inside `container`; returns the cleanup.
export function listenForZipDownload(container) {
  const onMessage = (e) => {
    const frame = container.querySelector('iframe');
    if (!frame || e.source !== frame.contentWindow) return;
    if (e.data?.type !== 'DOWNLOAD_ZIP' || typeof e.data.data !== 'string' || !BASE64.test(e.data.data)) return;
    const link = document.createElement('a');
    link.href = 'data:application/zip;base64,' + e.data.data;
    link.download = safeName(e.data.filename);
    link.click();
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
