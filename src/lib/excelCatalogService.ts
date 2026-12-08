import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';
import { categories } from '@/data/categories';
import { Product } from '@/types';
import {
  ALLOWED_SELLING_MODES,
  ALLOWED_STOCK_STATUSES,
  ALLOWED_UNITS,
  buildCatalogImportPreview,
  CatalogImportPreview,
  EXCEL_CATALOG_HEADERS,
  productToExcelRowValues,
  RawCatalogRow,
} from './excelCatalogUtils';

interface WorksheetWithDataValidations extends ExcelJS.Worksheet {
  dataValidations: {
    add: (address: string, validation: ExcelJS.DataValidation) => void;
    model: Record<string, ExcelJS.DataValidation>;
  };
}

function extractCellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text;
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result);
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('');
    }
  }
  return String(val);
}

export async function generateCatalogWorkbookBuffer(
  products: Product[],
  mode: 'TEMPLATE' | 'EXPORT'
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Pavan Sai KGS Admin';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Products', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.addRow([...EXCEL_CATALOG_HEADERS]);

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' },
  };
  headerRow.alignment = { vertical: 'middle' };
  headerRow.height = 24;

  const colWidths = [22, 28, 18, 20, 18, 14, 10, 10, 14, 12, 14, 10, 32, 32, 30, 28];
  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  if (mode === 'TEMPLATE') {
    sheet.addRow([
      '',
      'Kurnool Sona Masoori Rice',
      'Local Brand',
      'rice-grains',
      'Rice',
      'LOOSE',
      '1',
      'kg',
      62,
      70,
      'in_stock',
      'TRUE',
      '',
      '',
      'Aged raw sona masoori rice',
      'rice, sona masoori, grains',
    ]);
  } else {
    const sorted = [...products].sort((a, b) => {
      const nameCmp = (a.name || '').localeCompare(b.name || '');
      if (nameCmp !== 0) return nameCmp;
      return (a.sellingPrice || 0) - (b.sellingPrice || 0);
    });
    for (const p of sorted) {
      sheet.addRow(productToExcelRowValues(p));
    }
  }

  // Reference sheet for Excel Data Validation dropdowns
  const refSheet = workbook.addWorksheet('Reference');
  refSheet.addRow([
    'Category ID (Use This)',
    'Category Name (Reference)',
    'Existing Subcategories',
    'Selling Mode',
    'Unit',
    'Stock Status',
    'Active',
  ]);
  refSheet.getRow(1).font = { bold: true };
  [24, 24, 24, 16, 12, 16, 12].forEach((w, i) => {
    refSheet.getColumn(i + 1).width = w;
  });

  const existingSubcats = Array.from(
    new Set(
      products
        .map((p) => (p.subcategory || '').trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const subcategoryList =
    existingSubcats.length > 0
      ? existingSubcats
      : ['Rice', 'Dal', 'Cooking Oil', 'Spices', 'Tea', 'Biscuits', 'Snacks'];

  const maxRefRows = Math.max(
    categories.length,
    subcategoryList.length,
    ALLOWED_SELLING_MODES.length,
    ALLOWED_UNITS.length,
    ALLOWED_STOCK_STATUSES.length,
    2
  );

  for (let i = 0; i < maxRefRows; i++) {
    refSheet.addRow([
      categories[i]?.id || '',
      categories[i]?.name || '',
      subcategoryList[i] || '',
      ALLOWED_SELLING_MODES[i] || '',
      ALLOWED_UNITS[i] || '',
      ALLOWED_STOCK_STATUSES[i] || '',
      i === 0 ? 'TRUE' : i === 1 ? 'FALSE' : '',
    ]);
  }

  // Apply Excel Data Validation dropdowns down to row max(500, dataRows + 200)
  const lastValidationRow = Math.max(500, sheet.rowCount + 200);
  const catEnd = categories.length + 1;
  const subEnd = subcategoryList.length + 1;
  const modeEnd = ALLOWED_SELLING_MODES.length + 1;
  const unitEnd = ALLOWED_UNITS.length + 1;
  const statusEnd = ALLOWED_STOCK_STATUSES.length + 1;

  const validations = (sheet as WorksheetWithDataValidations).dataValidations;

  validations.add(`D2:D${lastValidationRow}`, {
    type: 'list',
    allowBlank: false,
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Category',
    error: 'Please select a valid Category ID from the dropdown (see Reference tab).',
    formulae: [`Reference!$A$2:$A$${catEnd}`],
  });

  validations.add(`E2:E${lastValidationRow}`, {
    type: 'list',
    allowBlank: true,
    showErrorMessage: false,
    errorStyle: 'information',
    formulae: [`Reference!$C$2:$C$${subEnd}`],
  });

  validations.add(`F2:F${lastValidationRow}`, {
    type: 'list',
    allowBlank: true,
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Selling Mode',
    error: 'Select PACKAGED or LOOSE.',
    formulae: [`Reference!$D$2:$D$${modeEnd}`],
  });

  validations.add(`H2:H${lastValidationRow}`, {
    type: 'list',
    allowBlank: true,
    showErrorMessage: false,
    errorStyle: 'warning',
    formulae: [`Reference!$E$2:$E$${unitEnd}`],
  });

  validations.add(`K2:K${lastValidationRow}`, {
    type: 'list',
    allowBlank: true,
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Stock Status',
    error: 'Select in_stock, low_stock, or out_of_stock.',
    formulae: [`Reference!$F$2:$F$${statusEnd}`],
  });

  validations.add(`L2:L${lastValidationRow}`, {
    type: 'list',
    allowBlank: true,
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Active Flag',
    error: 'Select TRUE or FALSE.',
    formulae: ['Reference!$G$2:$G$3'],
  });

  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function downloadCatalogWorkbook(
  products: Product[],
  mode: 'TEMPLATE' | 'EXPORT'
): Promise<void> {
  const buffer = await generateCatalogWorkbookBuffer(products, mode);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const dateStr = new Date().toISOString().split('T')[0];
  link.setAttribute(
    'download',
    mode === 'TEMPLATE' ? 'products_template.xlsx' : `pavan_sai_catalog_${dateStr}.xlsx`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function mapHeaderToField(header: string): keyof RawCatalogRow | null {
  const h = header.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (h === 'productid' || h === 'id') return 'productId';
  if (h === 'name' || h === 'productname') return 'name';
  if (h === 'brand') return 'brand';
  if (h === 'category') return 'category';
  if (h === 'subcategory') return 'subcategory';
  if (h === 'sellingmode' || h === 'mode') return 'sellingMode';
  if (h === 'weight') return 'weight';
  if (h === 'unit') return 'unit';
  if (h === 'sellingprice' || h === 'price') return 'sellingPrice';
  if (h === 'mrp') return 'mrp';
  if (h === 'stockstatus') return 'stockStatus';
  if (h === 'active' || h === 'isactive') return 'active';
  if (h === 'imageurl' || h === 'image') return 'imageUrl';
  if (h === 'additionalimages') return 'additionalImages';
  if (h === 'description') return 'description';
  if (h === 'searchkeywords' || h === 'keywords') return 'searchKeywords';
  return null;
}

export async function parseCatalogUploadFile(
  file: File,
  existingProducts: Product[]
): Promise<CatalogImportPreview> {
  const fileName = file.name.toLowerCase();

  if (fileName.endsWith('.csv')) {
    const csvRows = await new Promise<RawCatalogRow[]>((resolve, reject) => {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const parsed = (results.data as Record<string, unknown>[]).map((obj, idx) => {
            const raw: RawCatalogRow = { rowNumber: idx + 2 };
            for (const [k, v] of Object.entries(obj)) {
              const field = mapHeaderToField(k);
              if (field && field !== 'rowNumber') {
                (raw as unknown as Record<string, unknown>)[field] = v === null || v === undefined ? '' : String(v);
              }
            }
            return raw;
          });
          resolve(parsed);
        },
        error: (err) => reject(err),
      });
    });

    return buildCatalogImportPreview(csvRows, existingProducts);
  }

  const arrayBuffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);

  const sheet = workbook.getWorksheet('Products') || workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 1) {
    return {
      valid: false,
      errors: ['No worksheet or header row found in this Excel file.'],
      creates: [],
      updates: [],
      unchangedCount: 0,
    };
  }

  const headerRow = sheet.getRow(1);
  const colToField = new Map<number, keyof RawCatalogRow>();
  headerRow.eachCell((cell, colNumber) => {
    const field = mapHeaderToField(extractCellText(cell.value));
    if (field && field !== 'rowNumber') {
      colToField.set(colNumber, field);
    }
  });

  if (!Array.from(colToField.values()).includes('name')) {
    return {
      valid: false,
      errors: ['Missing required "Name" column in header row. Please use the downloaded Excel template.'],
      creates: [],
      updates: [],
      unchangedCount: 0,
    };
  }

  const rows: RawCatalogRow[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const raw: RawCatalogRow = { rowNumber: r };
    let hasValue = false;

    colToField.forEach((field, colNumber) => {
      const text = extractCellText(row.getCell(colNumber).value);
      if (text.trim() !== '') hasValue = true;
      (raw as unknown as Record<string, unknown>)[field] = text;
    });

    if (hasValue) {
      rows.push(raw);
    }
  }

  return buildCatalogImportPreview(rows, existingProducts);
}

export async function commitCatalogImport(
  preview: CatalogImportPreview
): Promise<{ created: number; updated: number }> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }
  if (!preview.valid) {
    throw new Error('Fix validation errors before applying import.');
  }

  const allChanges = [...preview.creates, ...preview.updates];
  const CHUNK_SIZE = 400;
  let created = 0;
  let updated = 0;

  for (let i = 0; i < allChanges.length; i += CHUNK_SIZE) {
    const chunk = allChanges.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const change of chunk) {
      if (change.action === 'CREATE') {
        const docRef = doc(collection(db, 'products'));
        batch.set(docRef, {
          ...change.payload,
          id: docRef.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        created++;
      } else if (change.action === 'UPDATE' && change.existingId) {
        const docRef = doc(db, 'products', change.existingId);
        batch.set(
          docRef,
          {
            ...change.payload,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        updated++;
      }
    }

    await batch.commit();
  }

  return { created, updated };
}
