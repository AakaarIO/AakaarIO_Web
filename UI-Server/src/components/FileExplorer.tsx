import React, { useEffect, useRef } from "react";

interface FileEntry {
  filename: string;
  code: string;
}

interface FileExplorerProps {
  files: FileEntry[];
}

export default function FileExplorer({ files }: FileExplorerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!iframeRef.current || !files.length) return;

    const safeFiles = files.map((f) => ({
      filename: f.filename,
      code: f.code
        .replace(/`/g, "\\`")
        .replace(/\$/g, "\\$")
        .replace(/<\/script>/gi, "<\\/script>"),
    }));

    const html = `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>File Explorer</title>

<style>
*{
  margin:0;
  padding:0;
  box-sizing:border-box;
}

body{
  display:flex;
  height:100vh;
  font-family:Arial, sans-serif;
}

#sidebar{
  width:260px;
  border-right:1px solid #ddd;
  overflow-y:auto;
  background:#f8f9fa;
}

#header{
  padding:12px;
  font-weight:bold;
  border-bottom:1px solid #ddd;
}

.file-item{
  padding:10px 14px;
  cursor:pointer;
  border-bottom:1px solid #eee;
}

.file-item:hover{
  background:#e9ecef;
}

.file-item.active{
  background:#dbeafe;
}

#viewer{
  flex:1;
  display:flex;
  flex-direction:column;
}

#topbar{
  padding:10px;
  border-bottom:1px solid #ddd;
  background:#fafafa;
}

button{
  padding:8px 12px;
  cursor:pointer;
}

pre{
  flex:1;
  overflow:auto;
  padding:16px;
  background:#111827;
  color:#f3f4f6;
  font-size:14px;
  line-height:1.5;
}
</style>
</head>

<body>

<div id="sidebar">
  <div id="header">Generated Files</div>
</div>

<div id="viewer">
  <div id="topbar">
    <button id="downloadBtn">Download Files</button>
  </div>
  <pre id="codeViewer"></pre>
</div>

<script>
const files = ${JSON.stringify(safeFiles)};

const sidebar = document.getElementById("sidebar");
const codeViewer = document.getElementById("codeViewer");

function showFile(index){
  document
    .querySelectorAll(".file-item")
    .forEach(el => el.classList.remove("active"));

  document
    .querySelectorAll(".file-item")[index]
    .classList.add("active");

  codeViewer.textContent = files[index].code;
}

files.forEach((file,index)=>{
  const item = document.createElement("div");
  item.className = "file-item";
  item.textContent = file.filename;

  item.onclick = () => showFile(index);

  sidebar.appendChild(item);
});

if(files.length){
  showFile(0);
}

document.getElementById("downloadBtn").onclick = () => {
  const blob = new Blob(
    [JSON.stringify(files,null,2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = "generated-files.json";
  a.click();

  URL.revokeObjectURL(url);
};
</script>

</body>
</html>
`;

    iframeRef.current.srcdoc = html;
  }, [files]);

  return (
    <iframe
      ref={iframeRef}
      sandbox="allow-scripts"
      className="w-full h-full border-0 rounded-lg"
      title="Generated Backend Files"
    />
  );
}