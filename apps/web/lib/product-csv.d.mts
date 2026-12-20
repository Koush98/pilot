export function parseProductCsv(text: string): {
  name: string;
  category: string;
  brand: string;
  size: string;
  type: string;
  description: string;
  buyingPrice: number;
  price: number;
  gst: number;
  unitOfMeasure: string;
  unitMultiple: number;
  sku: string;
  barcode: string;
}[];
