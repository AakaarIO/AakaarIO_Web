'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Editor from '@/pages/Editor';

export default function EditorPage() {
  const router = useRouter();
  const [editorState, setEditorState] = useState(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const stored = sessionStorage.getItem('editorState');
    if (stored) {
      try {
        setEditorState(JSON.parse(stored));
        sessionStorage.removeItem('editorState');
      } catch (e) {
        console.warn('Failed to parse editorState');
      }
    }
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return <Editor initialState={editorState} />;
}
