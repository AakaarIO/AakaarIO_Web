// Pages live in the editor store's document (every page's elements, not
// just the active one), so switching is just changing the active page.
export function usePages({
  store,
  pages,
  activePageId,
  setSelectedElementId,
  setSelectedElementIds,
}) {
  const clearSelection = () => {
    setSelectedElementId(null);
    setSelectedElementIds([]);
  };

  const switchPage = (pageId) => {
    if (pageId === activePageId) return;
    store.getState().setActivePageId(pageId);
    clearSelection();
  };

  const addPage = () => {
    store.getState().addPage();
    clearSelection();
  };

  const renamePage = (id, name) => {
    const page = pages.find(p => p.id === id);
    store.getState().renamePage(id, name.trim() || page?.name);
  };

  const deletePage = (id) => {
    if (pages.length <= 1) return;
    store.getState().deletePage(id);
    if (activePageId === id) clearSelection();
  };

  return { switchPage, addPage, renamePage, deletePage };
}
