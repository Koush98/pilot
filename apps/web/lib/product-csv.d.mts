export function parseProductCsv(text: string): { name: string; sku: string; price: number; unitOfMeasure: string; barcode: string | null; hsnSac: string | null }[];
