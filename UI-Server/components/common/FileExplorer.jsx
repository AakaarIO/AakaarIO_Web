'use client';

// components/common/FileExplorer.jsx
// Renders generated backend files in a sandboxed iframe
// Uses srcdoc technique — same as SandboxPreview for frontend agent
// Prism.js and JSZip loaded via CDN inside the iframe
//
// Security (review S1): the iframe is sandboxed WITHOUT allow-same-origin, so
// its messages arrive with origin "null" — an origin check cannot tell it from
// any other page. Instead the listener lives here, next to the iframe, and only
// accepts messages whose `source` is this iframe's own window. A page that
// frames or opens the editor can no longer trigger a download with a chosen
// name and content.

import { useEffect, useRef } from 'react';

const MAX_ZIP_BASE64 = 30 * 1024 * 1024;

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function safeZipName(name) {
  const base = String(name || 'backend-generated.zip').split(/[\\/]/).pop().replace(/[^\w.-]/g, '_').slice(0, 80);
  return base.endsWith('.zip') ? base : `${base || 'download'}.zip`;
}

export default function FileExplorer({ files }) {
  const frameRef = useRef(null);

  useEffect(() => {
    const onMessage = (e) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const msg = e.data;
      if (msg?.type !== 'DOWNLOAD_ZIP' || typeof msg.data !== 'string') return;
      if (msg.data.length > MAX_ZIP_BASE64 || !/^[A-Za-z0-9+/=]+$/.test(msg.data)) return;
      const link = document.createElement('a');
      link.href = 'data:application/zip;base64,' + msg.data;
      link.download = safeZipName(msg.filename);
      link.click();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!files || files.length === 0) return null;

  // Escape backticks and backslashes to safely embed code in JS template literal
  const escapeCode = (code) =>
    code.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$');

  // Build file tree HTML — group by folder
  const buildFileTree = () => {
    return files.map((file, i) => `
      <div class="file-item ${i === 0 ? 'active' : ''}"
           onclick="selectFile(${i})"
           id="file-item-${i}">
        <span class="file-icon">📄</span>
        <span class="file-name" title="${escapeHtml(file.filename)}">${escapeHtml(file.filename)}</span>
      </div>
    `).join('');
  };

  // Build files JS array embedded in srcdoc
  const buildFilesArray = () => {
    return `[${files.map(f => `{
      filename: \`${escapeCode(f.filename)}\`,
      code: \`${escapeCode(f.code)}\`
    }`).join(',')}]`;
  };

  const srcdoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>File Explorer</title>

  <!-- Prism.js for syntax highlighting -->
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/themes/prism-tomorrow.min.css"/>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/prism.min.js"></script>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/components/prism-typescript.min.js"></script>

  <!-- JSZip for Download All -->
  <script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>

  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', sans-serif;
      background: #0f172a;
      color: #e2e8f0;
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }

    /* Top bar */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 16px;
      background: #1e293b;
      border-bottom: 1px solid #334155;
      flex-shrink: 0;
    }
    .topbar-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .file-count-badge {
      background: rgba(59,130,246,0.15);
      border: 1px solid rgba(59,130,246,0.4);
      color: #60a5fa;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 10px;
      border-radius: 999px;
    }
    .title {
      font-size: 13px;
      font-weight: 700;
      color: #f1f5f9;
    }
    .download-btn {
      background: #2563eb;
      color: white;
      border: none;
      padding: 6px 14px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.2s;
    }
    .download-btn:hover { background: #1d4ed8; }

    /* Main layout */
    .main {
      display: flex;
      flex: 1;
      overflow: hidden;
    }

    /* File tree sidebar */
    .sidebar {
      width: 220px;
      background: #0f172a;
      border-right: 1px solid #1e293b;
      overflow-y: auto;
      flex-shrink: 0;
      padding: 8px 0;
    }
    .file-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 12px;
      cursor: pointer;
      font-size: 11px;
      color: #94a3b8;
      border-right: 2px solid transparent;
      transition: all 0.15s;
      white-space: nowrap;
      overflow: hidden;
    }
    .file-item:hover {
      background: rgba(255,255,255,0.04);
      color: #e2e8f0;
    }
    .file-item.active {
      background: rgba(59,130,246,0.12);
      color: #60a5fa;
      border-right-color: #3b82f6;
    }
    .file-name {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Code viewer */
    .code-panel {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .code-header {
      padding: 8px 16px;
      background: #1e293b;
      border-bottom: 1px solid #334155;
      font-size: 11px;
      font-family: monospace;
      color: #60a5fa;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .copy-btn {
      background: #334155;
      color: #94a3b8;
      border: none;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11px;
      cursor: pointer;
    }
    .copy-btn:hover { background: #475569; color: white; }
    .code-scroll {
      flex: 1;
      overflow: auto;
      background: #0f172a;
    }
    pre[class*="language-"] {
      margin: 0;
      padding: 16px;
      background: transparent !important;
      font-size: 12px;
      line-height: 1.6;
    }
  </style>
</head>
<body>

  <!-- Top bar -->
  <div class="topbar">
    <div class="topbar-left">
      <span class="title">Generated Backend</span>
      <span class="file-count-badge" id="file-count-badge"></span>
    </div>
    <button class="download-btn" onclick="downloadAll()">⬇ Download All ZIP</button>
  </div>

  <!-- Main layout -->
  <div class="main">
    <div class="sidebar" id="sidebar"></div>
    <div class="code-panel">
      <div class="code-header">
        <span id="current-filename">Select a file</span>
        <button class="copy-btn" onclick="copyCurrentFile()">Copy</button>
      </div>
      <div class="code-scroll">
        <pre><code class="language-typescript" id="code-display"></code></pre>
      </div>
    </div>
  </div>

  <script>
    const files = ${buildFilesArray()};
    let currentIndex = 0;

    // Build sidebar
    const sidebar = document.getElementById('sidebar');
    document.getElementById('file-count-badge').textContent = files.length + ' files';

    files.forEach((file, i) => {
      const item = document.createElement('div');
      item.className = 'file-item' + (i === 0 ? ' active' : '');
      item.id = 'file-item-' + i;
      item.innerHTML = '<span>📄</span><span class="file-name" title="' + file.filename + '">' + file.filename + '</span>';
      item.onclick = () => selectFile(i);
      sidebar.appendChild(item);
    });

    function selectFile(index) {
      // Remove active from previous
      document.querySelectorAll('.file-item').forEach(el => el.classList.remove('active'));
      document.getElementById('file-item-' + index).classList.add('active');

      currentIndex = index;
      const file = files[index];
      document.getElementById('current-filename').textContent = file.filename;

      const codeEl = document.getElementById('code-display');
      codeEl.textContent = file.code;
      Prism.highlightElement(codeEl);
    }

function copyCurrentFile() {
  const code = files[currentIndex].code;
  // Fallback copy using textarea (works in sandboxed iframes)
  const textarea = document.createElement('textarea');
  textarea.value = code;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    document.execCommand('copy');
    const btn = document.querySelector('.copy-btn');
    btn.textContent = 'Copied!';
    setTimeout(() => btn.textContent = 'Copy', 2000);
  } catch (err) {
    console.error('Copy failed:', err);
  }
  document.body.removeChild(textarea);
}
   async function downloadAll() {
  try {
    const zip = new JSZip();
    files.forEach(file => {
      zip.file(file.filename, file.code);
    });
    const base64 = await zip.generateAsync({ type: 'base64' });
    // Send to parent window to handle the download
    window.parent.postMessage({
      type: 'DOWNLOAD_ZIP',
      data: base64,
      filename: 'backend-generated.zip'
    }, '*');
  } catch (err) {
    console.error('Download failed:', err);
  }
}

    // Select first file on load
    if (files.length > 0) selectFile(0);
  </script>
</body>
</html>`;

  return (
    <iframe
      ref={frameRef}
      srcDoc={srcdoc}
      sandbox="allow-scripts"
      className="w-full h-full border-0"
      title="File Explorer"
    />
  );
}