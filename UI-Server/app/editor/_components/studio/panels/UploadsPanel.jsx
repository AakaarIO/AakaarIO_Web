'use client';

// Upload images (button or drop), then click or drag them onto the canvas.
// Lists this session's uploads plus every image already in the design, so
// they're still here after a reload.

import React, { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { fileToImage, fitSize, IMAGE_TYPES } from '../../../_lib/images';
import { imageItem, DRAG_MIME } from '../../../_lib/insert';
import { useEditorActions } from '../actions';
import { Section } from '../ui';
import { PanelBody, Empty } from './common';

export function UploadsPanel() {
  const a = useEditorActions();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);

  const images = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const img of [...a.uploads, ...a.documentImages]) {
      if (seen.has(img.src)) continue;
      seen.add(img.src);
      out.push(img);
    }
    return out;
  }, [a.uploads, a.documentImages]);

  const add = async (files) => {
    setError('');
    setBusy(true);
    try {
      for (const f of files) a.addUpload(await fileToImage(f));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PanelBody>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className="flex items-center justify-center w-full h-10 gap-2 rounded-lg text-[14px] font-semibold bg-[var(--s-accent)] text-[var(--s-on-accent)] hover:brightness-105 disabled:opacity-60"
      >
        <Upload size={17} /> {busy ? 'Uploading…' : 'Upload files'}
      </button>
      <input ref={input} type="file" accept={IMAGE_TYPES.join(',')} multiple className="sr-only" onChange={(e) => add([...e.target.files])} />

      <div
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add([...e.dataTransfer.files]);
        }}
        className={`px-4 py-6 text-xs text-center rounded-lg border-2 border-dashed transition-colors ${over ? 'border-[var(--s-accent)] bg-[var(--s-active)]' : 'border-[var(--s-border)] text-[var(--s-muted)]'}`}
      >
        Drop images here, or straight onto the canvas
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}

      <Section title="Images">
        {images.length ? (
          <div className="grid grid-cols-2 gap-2">
            {images.map((img) => {
              const size = fitSize(img.width, img.height);
              const item = imageItem(img.src, size.width, size.height);
              return (
                <button
                  key={img.src.slice(-40)}
                  type="button"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item))}
                  onClick={() => a.insertAtCenter(item)}
                  className="overflow-hidden rounded-lg h-28 border border-[var(--s-border)] hover:border-[var(--s-accent)] bg-[var(--s-raised)]"
                  title={img.name || 'Image'}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.src} alt={img.name || ''} className="object-cover w-full h-full" draggable={false} />
                </button>
              );
            })}
          </div>
        ) : (
          <Empty>Nothing uploaded yet.</Empty>
        )}
      </Section>
    </PanelBody>
  );
}
