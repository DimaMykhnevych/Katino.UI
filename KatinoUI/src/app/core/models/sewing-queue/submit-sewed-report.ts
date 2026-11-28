export interface SubmitSewedReport {
  productVariantId: string;
  actualSewedQuantity: number;
  orderItemId?: string;
  isCommentedItem?: boolean;
}
