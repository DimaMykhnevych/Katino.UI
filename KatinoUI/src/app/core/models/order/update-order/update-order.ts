import { DeliveryType } from 'src/app/core/enums/delivery-type';
import { PayerType } from 'src/app/core/enums/payer-type';
import { PaymentMethod } from 'src/app/core/enums/payment-method';
import { SaleType } from 'src/app/core/enums/sale-type';
import { UpdateOrderItem } from './update-order-item';
import { NpCityResponse } from '../../nova-post/np-city-response';
import { AddOrderNpOptionsSeat } from '../add-order/add-order-np-options-seat';
import { AddOrderRecipient } from '../add-order/add-order-recipient';
import { UpdateOrderAddressInfo } from './update-order-address-info';

export interface UpdateOrder {
  id: string;
  senderNpWarehouseId: string;
  recipientNpWarehouseId?: string;
  payerType: PayerType;
  paymentMethod: PaymentMethod;
  saleType: SaleType;
  sendUntilDate: Date;
  // Null keeps the stored creation date
  creationDateTime: Date | null;
  weight: number;
  deliveryType: DeliveryType;
  seatsAmount: number;
  description: string;
  cost: number;
  afterpaymentOnGoodsCost?: number;
  comment: string;

  orderItems: UpdateOrderItem[];
  orderNpOptionsSeats: AddOrderNpOptionsSeat[];
  customTags: string[];

  senderNpCity: NpCityResponse;
  recipientNpCity?: NpCityResponse;
  orderRecipient: AddOrderRecipient;
  addressInfo: UpdateOrderAddressInfo | null;
  generalOrderInfo?: string;
}
