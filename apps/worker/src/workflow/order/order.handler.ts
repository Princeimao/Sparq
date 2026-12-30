import { activeKey } from "../../services/store/sql.conversation.store";
import { replies } from "../../templets/replies";
import { CustomerRepository } from "../../repository/customer.repository";
import { ProductRepository } from "../../repository/product.repository";
import { OrderRepository } from "../../repository/order.repository";
import { FlowRepository } from "../../repository/flow.repository";
import { ConversationStore } from "../../services/store/conversation.store";
import { PaymentIntegrationManager } from "../../services/integrations";
import { FlowFallbackService } from "../../services/flow.fallback.service";
import {
  BusinessModule,
  MenuEntry,
  WorkflowHandler,
} from "../../types/handler";
import { WorkflowContext } from "../../types/workflowContext";
import { Intent } from "../../types/intent";
import { OrderStep } from "./order.state";
import { WorkflowStep } from "../../types/workflowStep";

const TTL = 3600000; // 1 hour

export class OrderHandler implements WorkflowHandler {
  readonly intents = [Intent.ORDER_PRODUCT] as const;
  readonly module: BusinessModule = "products";
  readonly menu: MenuEntry = {
    buttonId: "MENU_ORDER",
    module: "products",
    emoji: "",
    title: "Order Products",
    hint: "order anything from our catalog",
    textHint: "Type *order* to buy something",
  };

  constructor(
    private productRepository: ProductRepository,
    private customerRepository: CustomerRepository,
    private orderRepository: OrderRepository,
    private flowRepository: FlowRepository,
    private conversationStore: ConversationStore,
  ) {}

  // ─── Entry Point ───────────────────────────────────────────────────────────

  async start(ctx: WorkflowContext): Promise<void> {
    const query = ctx.message.interactiveId
      ? undefined
      : /^(?:please )?(?:buy|order|purchase) (?:an? )?(.+?) *[.!?]*$/i.exec(
          ctx.message.text.trim(),
        )?.[1];

    if (!query) {
      await ctx.whatsapp.sendTextMessage(replies.product);
      // Save state so next message triggers product search
      await this.conversationStore.set(this.key(ctx), {
        flowId: "ORDER",
        intent: Intent.ORDER_PRODUCT,
        step: WorkflowStep.WAITING_SELECTION,
        data: { userId: ctx.message.userId },
        expiresAt: Date.now() + TTL,
      });
      return;
    }

    await this.searchAndShowProducts(ctx, query);
  }

  async resume(ctx: WorkflowContext): Promise<void> {
    const step = ctx.state?.step as OrderStep | WorkflowStep | undefined;

    switch (step) {
      // First message had no query – user now typed the product name
      case WorkflowStep.WAITING_SELECTION:
        return this.searchAndShowProducts(ctx, ctx.message.text);

      case OrderStep.WAITING_PRODUCT_SELECTION:
        return this.handleProductSelected(ctx);

      case OrderStep.WAITING_ADDRESS_CONFIRMATION:
        return this.handleAddressConfirmation(ctx);

      case OrderStep.WAITING_CUSTOMER_DETAILS:
        return this.handleCustomerDetailCollection(ctx);

      case OrderStep.WAITING_ORDER_CONFIRMATION:
        return this.handleOrderConfirmation(ctx);

      default:
        await this.conversationStore.delete(this.key(ctx));
        await ctx.whatsapp.sendTextMessage(
          "Your session expired or something went wrong. Please start over.",
        );
    }
  }

  // ─── Product Search & Display ───────────────────────────────────────────────

  private async searchAndShowProducts(
    ctx: WorkflowContext,
    query: string,
  ): Promise<void> {
    const products = await this.productRepository.search(
      ctx.message.userId,
      query,
    );

    if (products.length === 0) {
      if (!ctx.state)
        await this.conversationStore.set(this.key(ctx), {
          flowId: "ORDER",
          intent: Intent.ORDER_PRODUCT,
          step: WorkflowStep.WAITING_SELECTION,
          data: { userId: ctx.message.userId },
          expiresAt: Date.now() + TTL,
        });
      await ctx.whatsapp.sendTextMessage(replies.noProduct);
      return;
    }

    // Save state
    await this.conversationStore.set(this.key(ctx), {
      flowId: "ORDER",
      intent: Intent.ORDER_PRODUCT,
      step: OrderStep.WAITING_PRODUCT_SELECTION,
      data: {
        userId: ctx.message.userId,
        productIds: products.map((p: any) => p.id),
      },
      expiresAt: Date.now() + TTL,
    });

    if (products.length === 1) {
      // Single product – show as a simple interactive button message
      const p = products[0]!;
      await ctx.whatsapp.sendInteractiveButtons({
        to: ctx.message.customerWaId,
        bodyText: `*${p.name}*\n${p.description ?? ""}\n\nPrice: ₹${p.price}`,
        headerText: "Product details",
        footerText: "Tap below to order",
        buttons: [
          { type: "reply", reply: { id: p.id, title: "Order Now" } },
          { type: "reply", reply: { id: "CANCEL", title: "Never mind" } },
        ],
      });
    } else {
      // Multiple products – show as interactive list
      await ctx.whatsapp.sendInteractiveListMessage({
        to: ctx.message.customerWaId,
        header: { type: "text", text: "Products Found" },
        body: `Here are products matching "${query}". Tap to select one:`,
        button: "View Products",
        sections: [
          {
            title: "Available Products",
            rows: products.map((p: any) => ({
              id: p.id,
              title: p.name.slice(0, 24),
              description: `₹${p.price}${p.description ? ` · ${p.description.slice(0, 60)}` : ""}`,
            })),
          },
        ],
        token: "", // token fetched internally by WhatsAppService
        footer: "Powered by Sparq",
      });
    }
  }

  // ─── Product Selected ───────────────────────────────────────────────────────

  private async handleProductSelected(ctx: WorkflowContext): Promise<void> {
    const selectedId = ctx.message.interactiveId;

    if (
      selectedId !== "CANCEL" &&
      (!selectedId || !ctx.state?.data.productIds?.includes(selectedId))
    ) {
      await ctx.whatsapp.sendTextMessage(replies.stale);
      return;
    }
    if (selectedId === "CANCEL") {
      await this.conversationStore.delete(this.key(ctx));
      await ctx.whatsapp.sendTextMessage("Request cancelled.");
      return;
    }

    const product = await this.productRepository.findById(
      selectedId,
      ctx.message.userId,
    );
    if (!product) {
      await ctx.whatsapp.sendTextMessage(
        "That product is no longer available. Please try again.",
      );
      await this.conversationStore.delete(this.key(ctx));
      return;
    }

    // Look up customer in the DB, linked to this WhatsApp account
    const customer = await this.customerRepository.findById(
      ctx.message.customerId,
      ctx.message.userId,
    );

    if (customer) {
      // Known customer → confirm their saved address
      const addresses = await this.customerRepository.getAddresses(customer.id);
      const primaryAddress = addresses[0];

      if (primaryAddress) {
        const addressText = [
          primaryAddress.line1,
          primaryAddress.line2,
          primaryAddress.city,
          primaryAddress.state,
          primaryAddress.pincode,
        ]
          .filter(Boolean)
          .join(", ");

        await this.conversationStore.set(this.key(ctx), {
          flowId: "ORDER",
          intent: Intent.ORDER_PRODUCT,
          step: OrderStep.WAITING_ADDRESS_CONFIRMATION,
          data: {
            selectedProductId: selectedId,
            quotedPrice: product.price,
            customerId: customer.id,
            addressId: primaryAddress.id,
            userId: ctx.message.userId,
          },
          expiresAt: Date.now() + TTL,
        });

        await ctx.whatsapp.sendInteractiveButtons({
          to: ctx.message.customerWaId,
          bodyText: `Delivery address:\n${addressText}`,
          headerText: `You selected: ${product.name}`,
          footerText: `Total: ₹${product.price}`,
          buttons: [
            {
              type: "reply",
              reply: {
                id: `CONFIRM_ADDRESS:${this.conversationStore.revision}`,
                title: "Yes, deliver here",
              },
            },
            {
              type: "reply",
              reply: {
                id: `CHANGE_ADDRESS:${this.conversationStore.revision}`,
                title: "Change address",
              },
            },
          ],
        });
        return;
      }
    }

    // Unknown customer or no address → check for a published WhatsApp Flow
    await this.startCustomerOnboarding(
      ctx,
      selectedId,
      product.name,
      product.price,
    );
  }

  // ─── New Customer Onboarding ────────────────────────────────────────────────

  private async startCustomerOnboarding(
    ctx: WorkflowContext,
    selectedProductId: string,
    productName: string,
    quotedPrice: number,
  ): Promise<void> {
    const fallbackService = new FlowFallbackService();

    // Check if the SaaS user has created a published WhatsApp Flow
    const flow =
      ctx.message.channel === "INSTAGRAM"
        ? null
        : await this.flowRepository.findPublishedFlowByNumberId(
            ctx.message.phoneNumberId,
            ctx.message.userId,
          );

    let sentFlowSuccessfully = false;

    if (flow && flow.whatsappSchema) {
      try {
        const flowToken = crypto.randomUUID();
        await ctx.whatsapp.sendWhatsAppFlow({
          flowId: (flow.whatsappSchema as any).flowId,
          flowToken,
          headerText: "Complete your order",
          bodyText: `Please fill details to complete your order of *${productName}*.`,
          cta: "Fill Details",
        });

        await this.conversationStore.set(this.key(ctx), {
          flowId: "ORDER",
          intent: Intent.ORDER_PRODUCT,
          step: OrderStep.WAITING_CUSTOMER_DETAILS,
          data: {
            selectedProductId,
            quotedPrice,
            userId: ctx.message.userId,
            metadata: { usingWhatsAppFlow: true, flowId: flow.id, flowToken },
          },
          expiresAt: Date.now() + TTL,
        });

        sentFlowSuccessfully = true;
      } catch (err) {
        console.warn(
          "[OrderHandler] WhatsApp native flow failed (likely phone restriction). Falling back to sequential text message flow.",
          err,
        );
        sentFlowSuccessfully = false;
      }
    }

    if (!sentFlowSuccessfully) {
      // Replicate the form fields sequentially via normal text messages
      let fields: Array<{ id: string; label: string; required?: boolean }> = [];

      if (flow && flow.flowSchema) {
        const extracted = fallbackService.extractFields(flow.flowSchema as any);
        if (extracted.length > 0) {
          fields = extracted;
        }
      }

      if (fields.length === 0) {
        fields = [
          { id: "name", label: "What is your full name?", required: true },
          {
            id: "phone",
            label: "Your phone number (with country code)?",
            required: true,
          },
          {
            id: "address_line1",
            label: "Street address (line 1)?",
            required: true,
          },
          { id: "city", label: "City?", required: true },
          { id: "state", label: "State?", required: true },
          { id: "pincode", label: "Pincode / ZIP?", required: true },
        ];
      }

      await this.conversationStore.set(this.key(ctx), {
        flowId: "ORDER",
        intent: Intent.ORDER_PRODUCT,
        step: OrderStep.WAITING_CUSTOMER_DETAILS,
        data: {
          selectedProductId,
          quotedPrice,
          userId: ctx.message.userId,
          detailFields: fields,
          detailIndex: 0,
          collectedDetails: {},
        },
        expiresAt: Date.now() + TTL,
      });

      const firstQ = fallbackService.buildQuestion(fields[0]!);
      await ctx.whatsapp.sendTextMessage(
        `Welcome! Let's get a few details to complete your order of *${productName}*.\n\n${firstQ}`,
      );
    }
  }

  // ─── Address Confirmation ────────────────────────────────────────────────────

  private async handleAddressConfirmation(ctx: WorkflowContext): Promise<void> {
    const reply = ctx.message.interactiveId ?? ctx.message.text.toLowerCase();
    const data = ctx.state!.data;

    if (reply === "CONFIRM_ADDRESS" || reply === "yes") {
      await this.createOrderAndSendPayment(ctx);
    } else if (reply === "CHANGE_ADDRESS") {
      // Collect new address sequentially
      const fields: Array<{ id: string; label: string; required?: boolean }> = [
        {
          id: "address_line1",
          label: "New street address (line 1)?",
          required: true,
        },
        { id: "city", label: "City?", required: true },
        { id: "state", label: "State?", required: true },
        { id: "pincode", label: "Pincode?", required: true },
      ];

      await this.conversationStore.set(this.key(ctx), {
        flowId: "ORDER",
        intent: Intent.ORDER_PRODUCT,
        step: OrderStep.WAITING_CUSTOMER_DETAILS,
        data: {
          ...data,
          detailFields: fields,
          detailIndex: 0,
          collectedDetails: {},
          changingAddress: true,
        },
        expiresAt: Date.now() + TTL,
      });

      await ctx.whatsapp.sendTextMessage(fields[0]!.label);
    } else {
      await ctx.whatsapp.sendTextMessage(
        "Please tap one of the buttons — 'Yes, deliver here' or 'Change address'.",
      );
    }
  }

  // ─── Sequential Detail Collection ───────────────────────────────────────────

  private async handleCustomerDetailCollection(
    ctx: WorkflowContext,
  ): Promise<void> {
    const data = ctx.state!.data;
    const fields = data.detailFields ?? [];
    const index = data.detailIndex ?? 0;
    const collected = data.collectedDetails ?? {};
    const currentField = fields[index];

    if (data.metadata?.usingWhatsAppFlow) {
      try {
        const parsed = JSON.parse(ctx.message.text);
        const response =
          typeof parsed === "string" ? JSON.parse(parsed) : parsed;
        if (
          ctx.message.interactiveId !== "FLOW_RESPONSE" ||
          response.flow_token !== data.metadata.flowToken
        )
          throw new Error("Invalid flow token");
        for (const key of ["address_line1", "city", "state", "pincode"]) {
          if (typeof response[key] !== "string")
            throw new Error("Incomplete form");
          collected[key] = response[key].trim();
        }
      } catch {
        await ctx.whatsapp.sendTextMessage(
          "Please complete the latest delivery form or type cancel.",
        );
        return;
      }
    } else if (!currentField) {
      await ctx.whatsapp.sendTextMessage(replies.stale);
      return;
    }

    // Save the answer to the current field
    if (currentField) collected[currentField.id] = ctx.message.text.trim();
    const nextIndex = index + 1;
    const nextField = fields[nextIndex];

    if (nextField) {
      // Ask the next field
      await this.conversationStore.set(this.key(ctx), {
        ...ctx.state!,
        data: {
          ...data,
          detailIndex: nextIndex,
          collectedDetails: collected,
        },
        expiresAt: Date.now() + TTL,
      });
      await ctx.whatsapp.sendTextMessage(nextField.label);
    } else {
      if (
        !collected.address_line1 ||
        !collected.city ||
        !collected.state ||
        !collected.pincode
      ) {
        await ctx.whatsapp.sendTextMessage(
          "A complete delivery address is required. Type cancel to restart.",
        );
        return;
      }
      await this.conversationStore.set(this.key(ctx), {
        ...ctx.state!,
        step: OrderStep.WAITING_ORDER_CONFIRMATION,
        data: {
          ...data,
          customerId: ctx.message.customerId,
          detailIndex: nextIndex,
          collectedDetails: collected,
        },
        expiresAt: Date.now() + TTL,
      });
      await ctx.whatsapp.sendInteractiveButtons({
        to: ctx.message.customerWaId,
        bodyText: `Order total: ₹${data.quotedPrice}\nConfirm delivery to ${collected.address_line1}, ${collected.city}, ${collected.state}, ${collected.pincode}?`,
        buttons: [
          {
            type: "reply",
            reply: {
              id: `CONFIRM_ORDER:${this.conversationStore.revision}`,
              title: "Confirm order",
            },
          },
          {
            type: "reply",
            reply: {
              id: `CANCEL_ORDER:${this.conversationStore.revision}`,
              title: "Cancel",
            },
          },
        ],
      });
    }
  }

  private async handleOrderConfirmation(ctx: WorkflowContext) {
    const reply =
      ctx.message.interactiveId ?? ctx.message.text.trim().toLowerCase();
    if (["CONFIRM_ORDER", "yes", "confirm"].includes(reply))
      return this.createOrderAndSendPayment(ctx);
    if (["no", "CANCEL_ORDER"].includes(reply)) {
      await this.conversationStore.delete(this.key(ctx));
      await ctx.whatsapp.sendTextMessage(replies.cancelled);
    } else await ctx.whatsapp.sendTextMessage(replies.confirm);
  }

  private async createOrderAndSendPayment(ctx: WorkflowContext) {
    const order = await this.orderRepository.createChecked(
      ctx.message,
      ctx.state!,
    );
    if (!order) {
      await ctx.whatsapp.sendTextMessage(
        "The product or price has changed. Type cancel, then select the product again.",
      );
      return;
    }
    let payment = replies.payment;
    try {
      const provider = await PaymentIntegrationManager.getActiveProvider(
        order.userId,
      );
      const link = await provider.createPaymentLink({
        amount: Math.round(order.amount! * 100),
        currency: "INR",
        productName: order.productName,
        customerPhone: ctx.message.customerWaId,
        idempotencyKey: order.id,
      });
      await this.orderRepository.updatePaymentLink(order.id, link.url);
      payment = `Complete your payment here: ${link.url}`;
    } catch {
      console.warn("Payment link unavailable for order", order.id);
    }
    await ctx.whatsapp.sendTextMessage(
      `Order received\nProduct: ${order.productName}\nAmount: ₹${order.amount}\nOrder ID: ${order.id}\n\n${payment}`,
    );
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  private key(ctx: WorkflowContext) {
    return activeKey(ctx.message.customerId);
  }
}
