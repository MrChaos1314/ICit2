import { readWorkbook, mapImportRows } from './importers';
import { importIdentity, buildInventoryImport } from './import-history';

self.onmessage = async ({ data }) => {
  try {
    let result;
    if (data.task === 'read') {
      result = readWorkbook(data.source, data.sheet, data.headerRow);
    } else if (data.task === 'preview') {
      const { workbook, mapping, supplier, source, filename } = data;
      const preview = mapImportRows(workbook.rows, mapping, supplier);
      const identity = await importIdentity(source, workbook, preview, supplier, filename);
      result = { preview, identity };
    } else if (data.task === 'plan') {
      result = buildInventoryImport(data.existing, data.history, data.request);
    } else throw new Error('Unknown import operation.');
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
