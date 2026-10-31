export function useElementOps({
  elements,
  setShowUndoToast,
  undoDocument,
  setElements,
  setLibraryItems,
  setSelectedElementId,
  setSelectedElementIds,
  selectedElementId,
  canvasRef,
  pan,
  zoom,
  setContextMenu,
  selectedElementIds,
}) {
  // --- Handlers ---
  // Every edit is recorded by the editor store now (immer patches), so
  // "saving to history" before a destructive edit only shows the Undo toast.
  const saveToHistory = () => {
    setShowUndoToast(true);
    setTimeout(() => setShowUndoToast(false), 5000);
  };

  const undo = () => {
    undoDocument();
    setShowUndoToast(false);
  };

  // Perfectly center the initial design
  const centerDesign = (elementsArray) => {
    // Find the main container (usually the first one or the one with type 'container')
    const container = elementsArray.find(el => el.type === 'container') || elementsArray[0];
    if (!container) return elementsArray;

    const offsetX = container.width / 2;
    const offsetY = container.height / 2;

    return elementsArray.map(el => ({
      ...el,
      x: el.x - offsetX,
      y: el.y - offsetY
    }));
  };

  const updateElement = (id, updatesOrUpdater, shouldMoveChildren = true) => {
    setElements(prev => {
      const element = prev.find(el => el.id === id);
      if (!element) return prev;

      const updates = typeof updatesOrUpdater === 'function' ? updatesOrUpdater(element) : updatesOrUpdater;

      // Only move children if position is changing AND shouldMoveChildren is true
      const dx = (shouldMoveChildren && updates.x !== undefined) ? updates.x - element.x : 0;
      const dy = (shouldMoveChildren && updates.y !== undefined) ? updates.y - element.y : 0;

      const updatesMap = { [id]: updates };

      // Recursively find all children and move them by the same delta
      const moveChildren = (parentId) => {
        prev.forEach(el => {
          if (el.parentId === parentId) {
            // Move child by same amount as parent
            updatesMap[el.id] = {
              ...(updatesMap[el.id] || {}),
              x: el.x + dx,  // Apply delta to current position
              y: el.y + dy   // Apply delta to current position
            };
            // Recursively move grandchildren
            moveChildren(el.id);
          }
        });
      };
      
      if (shouldMoveChildren && (dx !== 0 || dy !== 0)) {
        moveChildren(id);
      }

      return prev.map(el => updatesMap[el.id] ? { ...el, ...updatesMap[el.id] } : el);
    });
  };

  const updateElements = (ids, updatesOrUpdater, shouldMoveChildren = true) => {
    setElements(prev => {
      const updatesMap = {};
      
      ids.forEach(id => {
        const element = prev.find(el => el.id === id);
        if (!element) return;
        
        const updates = typeof updatesOrUpdater === 'function' ? updatesOrUpdater(element) : updatesOrUpdater;
        updatesMap[id] = { ...(updatesMap[id] || {}), ...updates };

        // Only calculate delta for position changes
        const dx = (shouldMoveChildren && updates.x !== undefined) ? updates.x - element.x : 0;
        const dy = (shouldMoveChildren && updates.y !== undefined) ? updates.y - element.y : 0;

        if (shouldMoveChildren && (dx !== 0 || dy !== 0)) {
          // Move direct children only (not grandchildren, to avoid double movement)
          const moveChildren = (parentId) => {
            prev.forEach(el => {
              if (el.parentId === parentId && !ids.includes(el.id)) {
                updatesMap[el.id] = {
                  ...(updatesMap[el.id] || {}),
                  x: el.x + dx,
                  y: el.y + dy
                };
              }
            });
          };
          moveChildren(id);
        }
      });
      
      return prev.map(el => updatesMap[el.id] ? { ...el, ...updatesMap[el.id] } : el);
    });
  };

  const deleteElement = (id) => {
    saveToHistory();
    const idsToDelete = [id];
    
    // Find all children recursively
    const findChildren = (parentId) => {
      elements.forEach(el => {
        if (el.parentId === parentId) {
          idsToDelete.push(el.id);
          findChildren(el.id);
        }
      });
    };
    findChildren(id);

    const elToDelete = elements.find(el => el.id === id);
    if (elToDelete && elToDelete.fromLibrary) {
      setLibraryItems(prev => prev.filter(item => item.name !== elToDelete.fromLibrary));
    }
    
    setElements(prev => prev.filter(el => !idsToDelete.includes(el.id)));
    setSelectedElementId(null);
  };

  const deleteElements = (ids) => {
    saveToHistory();
    const idsToDelete = [...ids];
    
    // Find all children for each ID recursively
    const findChildren = (parentId) => {
      elements.forEach(el => {
        if (el.parentId === parentId && !idsToDelete.includes(el.id)) {
          idsToDelete.push(el.id);
          findChildren(el.id);
        }
      });
    };
    
    ids.forEach(id => findChildren(id));

    const libraryNamesToRemove = elements
      .filter(el => idsToDelete.includes(el.id) && el.fromLibrary)
      .map(el => el.fromLibrary);
    
    if (libraryNamesToRemove.length > 0) {
      setLibraryItems(prev => prev.filter(item => !libraryNamesToRemove.includes(item.name)));
    }
    
    setElements(prev => prev.filter(el => !idsToDelete.includes(el.id)));
    setSelectedElementIds([]);
    if (idsToDelete.includes(selectedElementId)) setSelectedElementId(null);
  };

  const bringToFront = (id) => {
    setElements(prev => {
      const element = prev.find(el => el.id === id);
      const rest = prev.filter(el => el.id !== id);
      return [...rest, element];
    });
  };

  const bringToFrontMultiple = (ids) => {
    setElements(prev => {
      const elementsToMove = prev.filter(el => ids.includes(el.id));
      const rest = prev.filter(el => !ids.includes(el.id));
      return [...rest, ...elementsToMove];
    });
  };

  const sendToBack = (id) => {
    setElements(prev => {
      const element = prev.find(el => el.id === id);
      const rest = prev.filter(el => el.id !== id);
      return [element, ...rest];
    });
  };

  const sendToBackMultiple = (ids) => {
    setElements(prev => {
      const elementsToMove = prev.filter(el => ids.includes(el.id));
      const rest = prev.filter(el => !ids.includes(el.id));
      return [...elementsToMove, ...rest];
    });
  };

  const snapToGrid = (id) => {
    setElements(prev => prev.map(el => {
      if (el.id !== id) return el;
      return {
        ...el,
        x: Math.round(el.x / 24) * 24,
        y: Math.round(el.y / 24) * 24
      };
    }));
  };

  // --- Grouping ---------------------------------------------------
  // Groups share a groupId: clicking or dragging any member affects the
  // whole group, like a Figma group (not a new container in the tree).
  const groupElements = (ids) => {
    if (ids.length < 2) return;
    saveToHistory();
    const gid = `group-${Date.now()}`;
    setElements(prev => prev.map(el => (ids.includes(el.id) ? { ...el, groupId: gid } : el)));
  };

  const ungroupElements = (ids) => {
    const gids = new Set(
      elements.filter(el => ids.includes(el.id) && el.groupId).map(el => el.groupId)
    );
    if (gids.size === 0) return;
    saveToHistory();
    setElements(prev => prev.map(el => (gids.has(el.groupId) ? { ...el, groupId: undefined } : el)));
  };

  // Clicking any member of a group selects every member, like Figma.
  const selectWithGroup = (id) => {
    const el = elements.find(e => e.id === id);
    if (el?.groupId) {
      const mates = elements.filter(e => e.groupId === el.groupId).map(e => e.id);
      setSelectedElementIds(mates);
      setSelectedElementId(mates.length === 1 ? mates[0] : null);
    } else {
      setSelectedElementId(id);
      setSelectedElementIds([id]);
    }
  };

  const handleContextMenu = (e) => {
    e.preventDefault();
    const isElement = e.target.closest('.cursor-move');
    if (!isElement) return;

    // Get element ID from the closest .cursor-move
    // We can't easily get ID from DOM here without extra data-id, but we can find which element's bounding box contains the click
    const rect = canvasRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left - pan.x) / zoom;
    const y = (e.clientY - rect.top - pan.y) / zoom;

    const el = elements.find(item => 
      x >= item.x && x <= item.x + item.width && 
      y >= item.y && y <= item.y + item.height && 
      item.type !== 'container'
    );

    if (el) {
      setSelectedElementId(el.id);
      setContextMenu({ x: e.clientX, y: e.clientY, elementId: el.id });
    }
  };

  const addElement = (type) => {
    const newId = `${type}-${Date.now()}`;
    
    // Calculate spawn dimensions
    const width = type === 'container' ? 400 : 200;
    const height = type === 'container' ? 300 : 50;

    // Center of current viewport in world space
    const centerX = -pan.x / zoom;
    const centerY = -pan.y / zoom;

    // Snap to grid on creation
    const snapX = Math.round((centerX - (width / 2)) / 24) * 24;
    const snapY = Math.round((centerY - (height / 2)) / 24) * 24;

    // Auto-detect if element is inside a container
    let parentId = undefined;
    if (type !== 'container') {
      const containerElement = elements.find(el => 
        el.type === 'container' &&
        snapX >= el.x && snapX + width <= el.x + el.width &&
        snapY >= el.y && snapY + height <= el.y + el.height
      );
      if (containerElement) {
        parentId = containerElement.id;
      }
    }

    const newElement = {
      id: newId,
      type,
      x: snapX,
      y: snapY,
      width,
      height,
      content: type === 'text' ? 'New Text' : type === 'button' ? 'Click Me' : type === 'input' ? 'Placeholder' : '',
      style: type === 'button' ? 'bg-white text-slate-900 rounded-lg shadow-md' : type === 'text' ? 'text-white font-medium' : type === 'container' ? 'bg-slate-900/50 backdrop-blur-sm border border-white/10 rounded-2xl' : 'text-white',
      locked: false,
      ...(parentId && { parentId })
    };

    setElements(prev => [...prev, newElement]);
    setSelectedElementId(newId);
  };

  const addLibraryComponent = (libItem) => {
    const timestamp = Date.now();
    const mainId = `${libItem.type}-${timestamp}`;
    
    const centerX = -pan.x / zoom;
    const centerY = -pan.y / zoom;
    
    const offsetX = Math.round((centerX - (libItem.width / 2)) / 24) * 24;
    const offsetY = Math.round((centerY - (libItem.height / 2)) / 24) * 24;

    const newMainElement = {
      id: mainId,
      type: libItem.type,
      x: offsetX,
      y: offsetY,
      width: libItem.width,
      height: libItem.height,
      content: libItem.content || '',
      style: libItem.style,
      locked: false,
      fromLibrary: libItem.name
    };

    const childElements = (libItem.elements || []).map((el, idx) => ({
      ...el,
      id: `${el.type}-${timestamp}-${idx}`,
      parentId: mainId,
      x: offsetX + el.x,
      y: offsetY + el.y,
      locked: false
    }));

    setElements(prev => [...prev, newMainElement, ...childElements]);
    setSelectedElementId(mainId);
    setSelectedElementIds([mainId]);
  };

  const alignElements = (direction) => {
    if (selectedElementIds.length === 0 && !selectedElementId) return;
    
    const targetIds = selectedElementId ? [selectedElementId] : selectedElementIds;
    const selectedElements = elements.filter(el => targetIds.includes(el.id));
    
    if (selectedElements.length === 0) return;

    // Get the container for single-element alignment
    const container = elements.find(el => el.type === 'container');

    let minX, maxX, minY, maxY, centerX, centerY;

    if (targetIds.length === 1 && container) {
      // Align relative to container
      minX = container.x;
      maxX = container.x + container.width;
      minY = container.y;
      maxY = container.y + container.height;
      centerX = container.x + (container.width / 2);
      centerY = container.y + (container.height / 2);
    } else {
      // Align relative to selection bounding box
      minX = Math.min(...selectedElements.map(el => el.x));
      maxX = Math.max(...selectedElements.map(el => el.x + el.width));
      minY = Math.min(...selectedElements.map(el => el.y));
      maxY = Math.max(...selectedElements.map(el => el.y + el.height));
      centerX = (minX + maxX) / 2;
      centerY = (minY + maxY) / 2;
    }
    
    const updatesMap = {};

    const sortedElements = [...selectedElements].sort((a, b) => {
      if (direction === 'distribute-h') return a.x - b.x;
      if (direction === 'distribute-v') return a.y - b.y;
      return 0;
    });

    if (direction === 'distribute-h' && sortedElements.length > 2) {
      const totalWidth = sortedElements.reduce((sum, el) => sum + el.width, 0);
      const totalSpace = maxX - minX - totalWidth;
      const spacing = totalSpace / (sortedElements.length - 1);
      
      let currentX = minX;
      sortedElements.forEach((el, index) => {
        if (index === 0) {
          currentX += el.width + spacing;
          return;
        }
        updatesMap[el.id] = { x: currentX };
        currentX += el.width + spacing;
      });
    } else if (direction === 'distribute-v' && sortedElements.length > 2) {
      const totalHeight = sortedElements.reduce((sum, el) => sum + el.height, 0);
      const totalSpace = maxY - minY - totalHeight;
      const spacing = totalSpace / (sortedElements.length - 1);
      
      let currentY = minY;
      sortedElements.forEach((el, index) => {
        if (index === 0) {
          currentY += el.height + spacing;
          return;
        }
        updatesMap[el.id] = { y: currentY };
        currentY += el.height + spacing;
      });
    } else {
      targetIds.forEach(id => {
        const el = elements.find(item => item.id === id);
        if (!el) return;

        switch (direction) {
          case 'left': updatesMap[id] = { x: minX }; break;
          case 'right': updatesMap[id] = { x: maxX - el.width }; break;
          case 'top': updatesMap[id] = { y: minY }; break;
          case 'bottom': updatesMap[id] = { y: maxY - el.height }; break;
          case 'center-h': updatesMap[id] = { x: centerX - (el.width / 2) }; break;
          case 'center-v': updatesMap[id] = { y: centerY - (el.height / 2) }; break;
        }
      });
    }

    if (Object.keys(updatesMap).length > 0) {
      updateElements(Object.keys(updatesMap), (el) => updatesMap[el.id]);
    }
  };

  return {
    saveToHistory,
    undo,
    centerDesign,
    updateElement,
    updateElements,
    deleteElement,
    deleteElements,
    bringToFront,
    bringToFrontMultiple,
    sendToBack,
    sendToBackMultiple,
    snapToGrid,
    groupElements,
    ungroupElements,
    selectWithGroup,
    handleContextMenu,
    addElement,
    addLibraryComponent,
    alignElements,
  };
}
