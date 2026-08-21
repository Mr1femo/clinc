import { OrderPriority, OrderType, Prisma } from "@prisma/client";
import { AuthUser } from "../common/auth/auth-user";

export type OrderItemInput = {
  catalogCode?: string;
  nameAr: string;
  nameEn: string;
  quantity?: number;
  instructions?: string;
  metadata?: Record<string, unknown>;
  labTestId?: string;
  medicationId?: string;
  procedureId?: string;
  radiologyStudyId?: string;
};

export type CreateOrderInput = {
  encounterId: string;
  orderType: OrderType;
  priority?: OrderPriority;
  notes?: string;
  items: OrderItemInput[];
};

export interface OrderHandler {
  orderType: OrderType;
  departmentType: "LABORATORY" | "PHARMACY" | "NURSING" | "RADIOLOGY" | "ADMIN" | "OTHER";
  prefix: string;
  sequenceKind: string;
  onCreated(
    tx: Prisma.TransactionClient,
    orderId: string,
    input: CreateOrderInput,
    user: AuthUser,
  ): Promise<void>;
}

export const ORDER_HANDLER = Symbol("ORDER_HANDLER");
