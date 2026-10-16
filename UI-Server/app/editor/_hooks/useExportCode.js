import { selectActivePage } from '../_store/editorStore';
import { pageToComponents } from '../_engine/toTailwind';
import { variablesCss } from '../_lib/variables';
import { generateExportFiles } from '../_lib/exportFiles';

export function useExportCode({ store, setIsSubmitting, elements, setCopied }) {
  const handleExportCode = async () => {
    setIsSubmitting(true);
    try {
      // loaded on demand — the zip libraries stay out of the editor's first load
      const [{ default: JSZip }, { saveAs }] = await Promise.all([import('jszip'), import('file-saver')]);
      const zip = new JSZip();
      const files = generateExportFiles(elements, variablesCss(store.getState().doc.variables, store.getState().doc.modes));
      
      Object.entries(files).forEach(([name, content]) => {
        zip.file(name, content);
      });
      // One component per top-level frame, children nested (_engine/toTailwind).
      const page = selectActivePage(store.getState());
      if (page) pageToComponents(page).forEach(({ fileName, code }) => zip.file(`screens/${fileName}`, code));
      // Colour variables, one block per mode (switch with data-mode="Dark").
      const tokens = variablesCss(store.getState().doc.variables, store.getState().doc.modes);
      if (tokens) zip.file('tokens.css', `${tokens}\n`);

      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, 'aakaar-design-export.zip');
      
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error('Export failed:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const prepareDeployment = () => {
    const files = generateExportFiles(elements);
    // Explicitly deploy the standalone canvas preview, not an inferred React app.
    sessionStorage.setItem('aakaar:deployment-draft', JSON.stringify({
      name: 'Canvas preview', files: { 'index.html': files['index.html'] },
    }));
    window.location.assign('/deployments');
  };

  return { handleExportCode, prepareDeployment };
}
