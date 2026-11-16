'use client';

import { useState, useRef, useEffect } from 'react';
import { ArrowLeft, Sparkles, Code, Copy, Check, AlertCircle, Download } from 'lucide-react';
import BackendNicheSelector from '@/components/common/BackendNicheSelector';

import { useRouter } from '@/lib/navigate';
import { authHeaders } from '@/lib/api';
import CostPreview from '@/components/credits/CostPreview';
const MAX_CHARS = 500;

const EXAMPLE_PROMPTS = [
  'A todo list API with user auth and categories',
  'A blog API with posts, tags and authors',
  'An e-commerce store with products and orders',
  'A task manager with projects and team members',
  'A JWT auth system with refresh tokens',
];

function FileExplorer({ files }) {
  const iframeRef = useRef(null);

  useEffect(() => {
    if (!iframeRef.current || !files.length) return;

    const safeFiles = files.map(f => ({
      filename: f.filename,
      code: f.code.replace(/`/g, '\\`').replace(/\$/g, '\\$')
    }));

    // `<` as \u003c: a closing script tag inside a file can't end the <script> block early.
    const filesJson = JSON.stringify(safeFiles).replace(/</g, '\\u003c');

    const html = `<!DOCTYPE html>
<html>
  <head>
    <link rel='stylesheet' href='https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/themes/prism-tomorrow.min.css'>
    <script src='https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/prism.min.js'></script>
    <script src='https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/components/prism-typescript.min.js'></script>
    <script src='https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'></script>
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { display:flex; height:100vh; font-family:monospace; background:#0F172A; color:#E2E8F0; }
      #sidebar { width:220px; border-right:1px solid #1E293B; overflow-y:auto; padding:12px 0; flex-shrink:0; }
      .file-item { padding:8px 16px; cursor:pointer; font-size:13px; color:#94A3B8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .file-item:hover { background:#1E293B; color:#E2E8F0; }
      .file-item.active { background:#1E3A5F; color:#60A5FA; }
      #viewer { flex:1; overflow:auto; }
      #viewer pre { margin:0; min-height:100%; border-radius:0; }
      #viewer code { font-size:13px; line-height:1.6; }
      #dlbtn:hover { background:#1D4ED8; }
    </style>
  </head>
  <body>
    <div id='sidebar'></div>
    <div id='viewer'><pre><code class='language-typescript' id='code-display'></code></pre></div>
    <script>
      const files = ${filesJson};
      const sidebar = document.getElementById('sidebar');
      const codeDisplay = document.getElementById('code-display');
      function showFile(idx) {
        document.querySelectorAll('.file-item').forEach((el,i) => {
          el.classList.toggle('active', i === idx);
        });
        codeDisplay.textContent = files[idx].code;
        Prism.highlightElement(codeDisplay);
      }
      files.forEach((f, i) => {
        const el = document.createElement('div');
        el.className = 'file-item' + (i === 0 ? ' active' : '');
        el.textContent = f.filename;
        el.title = f.filename;
        el.onclick = () => showFile(i);
        sidebar.appendChild(el);
      });
      if (files.length) showFile(0);

    </script>
  </body>
</html>`;

    iframeRef.current.srcdoc = html;
  }, [files]);

  return (
    <iframe
      ref={iframeRef}
      sandbox="allow-scripts"
      className="w-full h-full border-0"
      title="Generated Backend Files"
    />
  );
}
export default function BackendGenerate() {
  const router = useRouter();
  const [description, setDescription] = useState('');
  const [niche, setNiche] = useState('REST CRUD API');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [copied, setCopied] = useState(false);
  const [charged, setCharged] = useState(null); // credits the last run used (X-Credits-Charged)

  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000';
  const endpoint = process.env.NEXT_PUBLIC_API_BACKEND_GENERATE || '/api/v1/app/backend/generate';

  const handleGenerate = async () => {
    if (!description.trim()) return;
    setIsLoading(true);
    setError('');
    setFiles([]);
    setSelectedFile(null);
    setCharged(null);

    try {
      const response = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ description: description.trim(), niche }),
      });

      if (response.headers.get('X-Credits-Charged') != null) setCharged(Number(response.headers.get('X-Credits-Charged')));
      if (!response.ok) {
        const data = await response.json();
        throw new Error(response.status === 401 ? 'Sign in to generate a backend.' : data.error || data.detail || 'Generation failed');
      }

      const data = await response.json();
      const generatedFiles = data.files || [];
      setFiles(generatedFiles);
      if (generatedFiles.length > 0) setSelectedFile(generatedFiles[0]);

    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

const handleCopy = () => {
  const fileToCopy = selectedFile || files[0];
  if (!fileToCopy) return;
  navigator.clipboard.writeText(fileToCopy.code);
  setCopied(true);
  setTimeout(() => setCopied(false), 2000);
};
  const handleDownloadZip = async () => {
  if (files.length === 0) return;
  const [{ default: JSZip }, { saveAs }] = await Promise.all([import('jszip'), import('file-saver')]);
  const zip = new JSZip();
  files.forEach((file) => {
    zip.file(file.filename, file.code);
  });
  const content = await zip.generateAsync({ type: 'blob' });
  saveAs(content, 'backend-project.zip');
};

  return (
    <div className="ui-zoom min-h-screen bg-gray-950 text-white flex flex-col">

      {/* Header */}
      <div className="border-b border-gray-800 px-6 py-4 flex items-center gap-4">
        <button
          onClick={() => router.push(homeHref())}
          aria-label="Back to Build"
          className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded-lg transition-all"
        >
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-lg font-bold text-white">Backend AI Generator</h1>
          <p className="text-xs text-gray-500">Generate production-ready Node.js + TypeScript backends</p>
        </div>
      </div>

      {/* Main Layout */}
      <div className="flex flex-1 overflow-hidden">

        {/* LEFT PANEL */}
        <div className="w-96 border-r border-gray-800 flex flex-col overflow-y-auto p-6 gap-6">

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                Describe Your Backend
              </label>
              <span className={`text-xs font-mono ${description.length > MAX_CHARS ? 'text-red-400' : 'text-gray-500'}`}>
                {description.length}/{MAX_CHARS}
              </span>
            </div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, MAX_CHARS))}
              placeholder="e.g. A task manager API with user auth, CRUD for tasks, and PostgreSQL..."
              className="w-full h-32 bg-gray-900 border border-gray-700 rounded-xl px-4 py-3 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
            />
          </div>

          <BackendNicheSelector value={niche} onChange={setNiche} />

          <button
            onClick={handleGenerate}
            disabled={!description.trim() || isLoading || description.length > MAX_CHARS}
            className="w-full flex items-center justify-center gap-2 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-all"
          >
            {isLoading
              ? <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
              : <Sparkles size={18} />
            }
            {isLoading ? 'Generating...' : 'Generate Backend'}
          </button>
          <CostPreview action="backend.generate" prompt={description} charged={isLoading ? null : charged} />

          <div className="space-y-2">
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Try an Example</label>
            <div className="space-y-2">
              {EXAMPLE_PROMPTS.map((prompt, i) => (
                <button
                  key={i}
                  onClick={() => setDescription(prompt)}
                  className="w-full text-left text-xs text-gray-500 hover:text-gray-300 px-3 py-2 rounded-lg hover:bg-gray-800 transition-all border border-transparent hover:border-gray-700"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT PANEL */}
        <div className="flex-1 flex flex-col overflow-hidden">

          {/* Empty state */}
          {!isLoading && files.length === 0 && !error && (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-12">
              <div className="w-16 h-16 bg-blue-600/10 rounded-2xl flex items-center justify-center mb-4">
                <Code size={32} className="text-blue-400" />
              </div>
              <h2 className="text-xl font-bold text-white mb-2">Ready to Generate</h2>
              <p className="text-gray-500 text-sm max-w-sm">
                Describe your backend and select a type. Gemini will generate
                production-ready TypeScript files with Express + Prisma.
              </p>
            </div>
          )}

          {/* Loading */}
          {isLoading && (
            <div className="flex-1 flex flex-col items-center justify-center gap-4">
              <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin" />
              <p className="text-gray-400 text-sm">Gemini is generating your backend...</p>
              <p className="text-gray-600 text-xs">This may take 10–20 seconds</p>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="flex-1 flex flex-col items-center justify-center p-12">
              <div className="flex items-center gap-3 bg-red-500/10 border border-red-500/30 rounded-xl px-6 py-4 max-w-md">
                <AlertCircle size={20} className="text-red-400 shrink-0" />
                <div>
                  <p className="text-red-400 font-semibold text-sm">Generation Failed</p>
                  <p className="text-red-300/70 text-xs mt-1">{error}</p>
                </div>
              </div>
              <button onClick={handleGenerate} className="mt-4 text-sm text-blue-400 hover:text-blue-300 underline">
                Try again
              </button>
            </div>
          )}

{files.length > 0 && !isLoading && (
  <div className="flex-1 flex flex-col overflow-hidden">
    {/* Top bar with buttons */}
    <div className="flex items-center justify-between px-6 py-3 border-b border-gray-800 shrink-0">
      <div className="flex items-center gap-3">
        <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
          {files.length} files generated
        </span>
        <span className="px-2 py-0.5 bg-green-500/10 border border-green-500/30 text-green-400 text-xs rounded-full">
          {niche}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {/* Copy current file */}
        <button
          onClick={handleCopy}
          disabled={!selectedFile}
          className="flex items-center gap-2 px-3 py-1.5 text-xs text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 rounded-lg transition-all disabled:opacity-50"
        >
          {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
          {copied ? 'Copied!' : 'Copy File'}
        </button>
        {/* Download ZIP */}
        <button
          onClick={handleDownloadZip}
          className="flex items-center gap-2 px-3 py-1.5 text-xs text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-all"
        >
          <Download size={14} />
          Download ZIP
        </button>
      </div>
    </div>
    {/* iframe file explorer */}
    <div className="flex-1">
      <FileExplorer files={files} />
    </div>
  </div>
)}
        </div>
      </div>
    </div>
  );
}