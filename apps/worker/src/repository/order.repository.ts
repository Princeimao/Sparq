import type { ConversationState } from "../types/conversationState";
import type { IncomingMessage } from "../types/message";
import { completeRequest } from "../services/store/sql.conversation.store";
import { BaseRepository } from "./base.repository";

export class OrderRepository extends BaseRepository {
  async createChecked(
    { customerId, userId }: IncomingMessage,
    state: ConversationState,
  ) {
    const {
      selectedProductId,
      collectedDetails: address,
      addressId,
      changingAddress,
    } = state.data;
    if (!selectedProductId || customerId !== state.data.customerId) return null;
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({
        where: { id: selectedProductId, userId, stock: { gt: 0 } },
      });
      if (!product || product.price !== state.data.quotedPrice) return null;
      const savedId = changingAddress ? undefined : addressId;
      if (
        !savedId &&
        (!address?.address_line1 ||
          !address.city ||
          !address.state ||
          !address.pincode)
      )
        return null;
      const reserved = await tx.product.updateMany({
        where: {
          id: product.id,
          userId,
          price: product.price,
          stock: { gt: 0 },
        },
        data: { stock: { decrement: 1 } },
      });
      if (!reserved.count) return null;
      const order = await tx.order.create({
        data: {
          productName: product.name,
          amount: product.price,
          currency: "INR",
          status: "PENDING",
          customer: { connect: { id: customerId, userId } },
          user: { connect: { id: userId } },
          shippingAddress: savedId
            ? { connect: { id: savedId, customerId } }
            : {
                create: {
                  customer: { connect: { id: customerId } },
                  line1: address!.address_line1!,
                  city: address!.city!,
                  state: address!.state!,
                  pincode: address!.pincode!,
                  country: "India",
                },
              },
        },
      });
      await completeRequest(tx, state, customerId, userId, {
        orderId: order.id,
      });
      return order;
    });
  }

  async findById(id: string) {
    return this.prisma.order.findUnique({
      where: { id },
    });
  }

  async findByCustomer(customerId: string) {
    return this.prisma.order.findMany({
      where: {
        customerId,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async updatePaymentLink(id: string, paymentLink: string) {
    return this.prisma.order.update({
      where: { id },
      data: { paymentLink },
    });
  }

  async updateStatus(
    id: string,
    status: "PENDING" | "PAID" | "COMPLETED" | "CANCELLED",
  ) {
    return this.prisma.order.update({
      where: { id },
      data: { status },
    });
  }
}
