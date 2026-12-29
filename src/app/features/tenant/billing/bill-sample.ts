import { BillDetail } from './bills.service';
/** A made-up bill for previewing a format in Settings. It is never saved and uses the workspace's own name. */
export function sampleBill(workspaceName: string, locationName: string): BillDetail {
  const line = (lineNo: number, productName: string, variantName: string, unitSymbol: string, quantity: number, unitPrice: number,
    lineDiscount: number, taxRatePct: number) => {
    const gross = Math.round(quantity * unitPrice * 100) / 100;
    const tax = Math.round(((gross - lineDiscount) * taxRatePct)) / 100;
    return { lineNo, productName, variantName, unitSymbol, quantity, unitPrice, lineGross: gross, lineDiscount, taxRatePct, lineTax: tax,
      lineTotal: Math.round((gross - lineDiscount + tax) * 100) / 100, returnedQuantity: 0, returnedNet: 0, returnedTax: 0 };
  };
  const items = [
    line(1, 'Wire nails', '2 inch', 'kg', 5, 85, 0, 18),
    line(2, 'Hex bolt', 'M8 x 40 mm', 'pc', 24, 12, 18, 18),
    line(3, 'PVC pipe', '25 mm', 'm', 12, 46.5, 0, 18)
  ];
  const sum = (pick: (item: (typeof items)[number]) => number) => Math.round(items.reduce((total, item) => total + pick(item), 0) * 100) / 100;
  const grandTotal = sum(item => item.lineTotal);
  return {
    id: 'sample', number: 'MS/2026-27/00042', status: 'final', createdAt: new Date().toISOString(), voidedAt: null, voidReason: null,
    workspace: { name: workspaceName, gstin: '27ABCDE1234F1Z5' },
    location: { id: 'sample', name: locationName, address: '', city: '' },
    party: { id: 'sample', name: 'Ramesh Traders', phone: '98200 12345', gstin: '', address: 'Market Road', city: 'Pune' },
    subtotal: sum(item => item.lineGross), discountTotal: sum(item => item.lineDiscount), taxTotal: sum(item => item.lineTax), grandTotal,
    paidTotal: 1000, balance: Math.round((grandTotal - 1000) * 100) / 100, returnedTotal: 0, refundedTotal: 0, returns: [],
    items, payments: [{ mode: 'upi', amount: 1000, reference: '' }], collections: []
  };
}
