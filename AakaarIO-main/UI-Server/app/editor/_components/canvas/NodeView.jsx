'use client';

// One element on the canvas. Pointer-down hands off to the gesture engine
// (_engine/interaction.js), which moves the DOM node directly while a
// gesture runs and commits once at the end. Memoised, and the store hands
// out a stable `element` object per unchanged node, so editing one element
// re-renders one NodeView. Double-click edits text in place.

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Lock } from 'lucide-react';
import { playPresetAnimation } from '../../_lib/effects';
import { elementInlineStyle, textAlignOf } from '../../_lib/elementStyle';
import { useEditorStoreApi } from '../../_store/editorStore';
import { prefersReducedMotion } from '@/lib/userSettings';

export const EDITABLE_TYPES = new Set(['text', 'button', 'logo', 'input']);

// Put the caret at the end and select everything, like Canva does on entry.
function selectAll(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function EditableText({ value, className, onDone, singleLine }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    ref.current.focus();
    selectAll(ref.current);
  }, []);
  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      className={`${className} outline-none cursor-text select-text`}
      style={{ userSelect: 'text', pointerEvents: 'auto', minWidth: 4 }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (singleLine && e.key === 'Enter')) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => onDone(e.currentTarget.innerText.replace(/\n$/, ''))}
    >
      {value}
    </div>
  );
}

/**
 * The visual content of an element (shared by the canvas and thumbnails).
 * `editing` turns the text into an in-place editor.
 */
export function ElementContent({ element, contentRef, editing = false, onEditDone }) {
  const { id, type, content, style = '' } = element;
  const align = textAlignOf(element);
  const text = (cls, singleLine) =>
    editing ? <EditableText value={content} className={cls} onDone={onEditDone} singleLine={singleLine} /> : <div className={cls}>{content}</div>;

  return (
    <div ref={contentRef} data-anim-id={id} className={`w-full h-full ${style}`} style={elementInlineStyle(element)}>
      {type === 'text' && (
        <div
          className={`flex flex-col w-full h-full pointer-events-none ${
            align === 'center' ? 'justify-center items-center text-center' : align === 'right' ? 'justify-end items-end text-right' : 'justify-center items-start text-left'
          }`}
        >
          {text('max-w-full leading-tight whitespace-pre-wrap break-words', false)}
        </div>
      )}
      {type === 'button' && <div className="flex items-center justify-center w-full h-full font-semibold pointer-events-none">{text('', true)}</div>}
      {type === 'logo' && <div className="flex items-center justify-center w-full h-full text-xl font-bold tracking-tight pointer-events-none">{text('', true)}</div>}
      {type === 'input' && (
        <div className="flex flex-col justify-center w-full h-full px-4 pointer-events-none">
          <span className="text-[9px] uppercase font-bold mb-1 tracking-widest opacity-50">Input Label</span>
          {editing ? text('text-sm font-medium opacity-90', true) : <div className="text-sm font-medium truncate opacity-90">{content || 'Enter text here...'}</div>}
        </div>
      )}
      {type === 'image' && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={content} alt="" draggable={false} className="w-full h-full pointer-events-none select-none" style={{ objectFit: element.css?.objectFit || 'cover', borderRadius: 'inherit' }} />
      )}
      {type === 'container' && <div className="w-full h-full pointer-events-none" />}
    </div>
  );
}

export const NodeView = React.memo(function NodeView({ element, index, isSelected, isEditing, activeTool, peerColor, onPointerDown, onEditDone }) {
  const { id, type, x, y, width, height, locked, animation } = element;
  const contentRef = useRef(null);
  const store = useEditorStoreApi();
  const { nodeRegistry } = store.getState();

  const register = useCallback(
    (el) => {
      if (el) nodeRegistry.set(id, el);
      else if (nodeRegistry.get(id)) nodeRegistry.delete(id);
    },
    [id, nodeRegistry],
  );

  // "On load" trigger: play once when this element enters the canvas
  // (first mount — including switching back to the page it lives on).
  useEffect(() => {
    const reduced = prefersReducedMotion(); // system setting or /settings
    if (!reduced && animation?.trigger === 'load' && animation.preset && animation.preset !== 'none') {
      playPresetAnimation(contentRef.current, animation.preset, animation);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={register}
      data-node-id={id}
      onPointerDown={(e) => onPointerDown(e, id)}
      onDoubleClick={(e) => {
        if (activeTool !== 'move' || locked || !EDITABLE_TYPES.has(type)) return;
        e.stopPropagation();
        store.getState().setUI({ editingId: id });
      }}
      // 'group' class is essential for group-hover sensitivity in nested elements
      className={`canvas-element absolute left-0 top-0 group ${isEditing ? '' : 'select-none'} ${locked || activeTool !== 'move' ? 'cursor-default' : 'cursor-move'}`}
      style={{
        transform: `translateX(${x}px) translateY(${y}px)`,
        width,
        height,
        // A selected frame is not lifted (it would cover its own children);
        // the overlay draws its handles above everything anyway.
        zIndex: type === 'container' ? index + 100 : index + 500 + (isSelected ? 500 : 0),
        // Only the Move tool interacts with elements; Hand pans and the
        // drawing tools (Frame, Rectangle, Ellipse, Text) draw over them.
        pointerEvents: activeTool === 'move' ? 'auto' : 'none',
      }}
    >
      <div
        className="relative w-full h-full"
        style={{ pointerEvents: activeTool === 'move' ? 'auto' : 'none', boxShadow: !isSelected && peerColor ? `0 0 0 2px ${peerColor}` : undefined }}
        onMouseEnter={() => {
          if (animation?.trigger === 'hover' && animation.preset && animation.preset !== 'none' && activeTool === 'move') {
            playPresetAnimation(contentRef.current, animation.preset, animation);
          }
        }}
      >
        <ElementContent element={element} contentRef={contentRef} editing={isEditing} onEditDone={(text) => onEditDone(id, text)} />

        {locked && (
          <div className="absolute transition-colors top-2 right-2 text-white/30 group-hover:text-white/60">
            <Lock size={12} />
          </div>
        )}
      </div>
    </div>
  );
});
