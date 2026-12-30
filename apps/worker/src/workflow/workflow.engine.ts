import { IncomingMessage } from "../types/message";
import { WorkflowRegistry } from "./workflow.registry";
import type { ConversationStore } from "../services/store/conversation.store";
import { activeKey } from "../services/store/sql.conversation.store";
import type { LlmService } from "../services/llm.service";
import { Intent } from "../types/intent";
import { ChannelSender } from "../types/channel";
import { MessageRouter } from "../services/message.router";
import type { getBusinessCapabilities } from "../services/business-capabilities";
import { replies } from "../templets/replies";

export class WorkflowEngine {
  private readonly router = new MessageRouter();
  constructor(
    private store: ConversationStore,
    private llm: Pick<LlmService, "parseIntent">,
    private registry: WorkflowRegistry,
    private capabilities: (
      userId: string,
    ) => ReturnType<typeof getBusinessCapabilities>,
  ) {}

  async process(message: IncomingMessage, whatsapp: ChannelSender) {
    const key = activeKey(message.customerId);
    const state = await this.store.get(key);
    const { enabled, businessName } = await this.capabilities(message.userId);
    const menu = this.registry
      .menuEntries()
      .filter((entry) =>
        enabled.has(this.registry.resolveButton(entry.buttonId)!),
      );
    // Interactive confirmations are valid only for the revision that issued them.
    if (
      message.interactiveId &&
      /^(CONFIRM_|CANCEL_|CHANGE_ADDRESS)/.test(message.interactiveId)
    ) {
      const [action, revision] = message.interactiveId.split(":");
      if (
        !state?.revision ||
        revision !== state.revision ||
        message.interactiveId !== action + ":" + revision
      )
        return whatsapp.sendTextMessage(replies.stale);
      message = { ...message, interactiveId: action };
    }
    const ctx = { message, whatsapp, menu, businessName };
    const button = this.registry.resolveButton(message.interactiveId ?? "");
    const route = message.interactiveId
      ? undefined
      : this.router.route(message.text);
    const direct =
      button ?? (route && route.confidence >= 0.85 ? route.intent : undefined);
    const text = message.text.trim().toLowerCase();
    if (direct === Intent.GREETING || direct === Intent.HELP) {
      return this.registry.get(direct)!.start(ctx);
    }
    if (state && !message.interactiveId && text === "cancel") {
      await this.store.delete(key);
      return whatsapp.sendTextMessage(replies.cancelled);
    }
    if (direct && this.registry.moduleFor(direct) && !enabled.has(direct))
      return whatsapp.sendTextMessage(
        this.registry.get(direct) ? replies.unavailable : replies.unsupported,
      );

    if (state) {
      if (
        !enabled.has(state.intent) ||
        (state.data.userId && state.data.userId !== message.userId)
      )
        return whatsapp.sendTextMessage(replies.unavailable);
      if (
        button ||
        (direct && this.registry.moduleFor(direct) && direct !== state.intent)
      )
        return whatsapp.sendTextMessage(replies.continue);
      if (
        message.interactiveId &&
        ![
          "WAITING_PRODUCT_SELECTION",
          "WAITING_SERVICE_SELECTION",
          "WAITING_STAFF_SELECTION",
          "WAITING_LOCATION_CHOICE",
          "WAITING_CONFIRMATION",
          "WAITING_ADDRESS_CONFIRMATION",
          "WAITING_ORDER_CONFIRMATION",
        ].includes(state.step) &&
        !(
          message.interactiveId === "FLOW_RESPONSE" &&
          state.data.metadata?.usingWhatsAppFlow
        )
      )
        return whatsapp.sendTextMessage(replies.stale);
      const handler = this.registry.get(state.intent);
      if (!handler) return whatsapp.sendTextMessage(replies.stale);
      return handler.resume({ ...ctx, state });
    }

    if (message.interactiveId && !button)
      return whatsapp.sendTextMessage(replies.stale);
    const llm =
      !direct && enabled.size
        ? await this.llm.parseIntent(message.text)
        : undefined;
    const intent =
      direct ?? (llm && llm.confidence >= 0.85 ? llm.intent : Intent.UNKNOWN);
    if (this.registry.moduleFor(intent) && !enabled.has(intent))
      return whatsapp.sendTextMessage(replies.unavailable);
    const handler = this.registry.get(intent);
    if (!handler) return whatsapp.sendTextMessage(replies.unsupported);
    // Model guesses may suggest a menu, never collect customer data on their own.
    if (llm && this.registry.moduleFor(intent)) {
      return this.registry
        .get(Intent.HELP)!
        .start({
          ...ctx,
          menu: menu.filter(
            (entry) => this.registry.resolveButton(entry.buttonId) === intent,
          ),
        });
    }
    return handler.start({ ...ctx, llm });
  }
}
