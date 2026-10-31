'use client';

import React from 'react';
import { NodeView } from './NodeView';
import { Overlay } from './Overlay';
import { ConnectorView } from './ConnectorView';
import { useEditorStore } from '../../_store/editorStore';

// The elements of the active page plus their selection overlay, inside the
// canvas's pan/zoom transform.
export function CanvasNodes({ elements, showOnlyDisplay, selectedElementIds, zoom, activeTool, peerSelections, onNodePointerDown, onResizeStart, onEditDone }) {
  const editingId = useEditorStore((s) => s.ui.editingId);
  const byId = React.useMemo(() => new Map(elements.map((e) => [e.id, e])), [elements]);
  return (
    <>
      {elements
        .filter((el) => !el.hidden && (!showOnlyDisplay || el.type === 'container'))
        .map((el, index) =>
          el.type === 'connector' ? (
            <ConnectorView
              key={el.id}
              connector={el}
              byId={byId}
              index={index}
              isSelected={selectedElementIds.includes(el.id)}
              activeTool={activeTool}
              onPointerDown={onNodePointerDown}
            />
          ) : (
          <NodeView
            key={el.id}
            element={el}
            index={index}
            isSelected={selectedElementIds.includes(el.id)}
            isEditing={editingId === el.id}
            activeTool={activeTool}
            peerColor={peerSelections[el.id]}
            onPointerDown={onNodePointerDown}
            onEditDone={onEditDone}
          />
          ),
        )}
      <Overlay elements={elements} selectedIds={editingId ? [] : selectedElementIds} zoom={zoom} onResizeStart={onResizeStart} />
    </>
  );
}
