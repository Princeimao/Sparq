import { strict as assert } from "node:assert";
import { test } from "node:test";
import { WorkflowEngine } from "./workflow.engine";
import { WorkflowRegistry } from "./workflow.registry";
import { GreetingHandler } from "./greeting/greeting.handler";
import { UnknownHandler } from "./system/system.handlers";
import { Intent } from "../types/intent";
import type { ChannelSender } from "../types/channel";
import type { ConversationState } from "../types/conversationState";
import { replies } from "../templets/replies";
import { offers } from "../services/business-capabilities";

function harness(intents: Intent[], state: ConversationState | null = null) {
  const sent: unknown[] = [];
  const calls: string[] = [];
  const registry = new WorkflowRegistry()
    .register(new GreetingHandler())
    .register(new UnknownHandler());
  const actions = [
    [Intent.BOOK_APPOINTMENT, "MENU_BOOK"],
    [Intent.RESERVE_TABLE, "MENU_RESERVE"],
    [Intent.ORDER_PRODUCT, "MENU_ORDER"],
  ] as const;
  for (const [intent, buttonId] of actions) {
    const module = intent === Intent.ORDER_PRODUCT ? "products" : "bookings";
    registry.register({
      intents: [intent],
      module,
      menu: {
        module,
        buttonId,
        title: buttonId,
        hint: "",
        textHint: "",
        emoji: "",
      },
      async start() {
        calls.push("start:" + intent);
      },
      async resume(ctx) {
        assert.equal(ctx.message.interactiveId, "CONFIRM_APPT");
        calls.push("resume:" + intent);
      },
    });
  }
  const engine = new WorkflowEngine(
    {
      get: async () => state,
      set: async () => assert.fail(),
      delete: async () => assert.fail(),
    },
    {
      async parseIntent() {
        calls.push("llm");
        return {
          intent: Intent.BOOK_APPOINTMENT,
          confidence: 0.1,
          entities: {},
          needsSelection: false,
        };
      },
    },
    registry,
    async () => ({ enabled: new Set(intents), businessName: "Acme" }),
  );
  const channel: ChannelSender = {
    async sendTextMessage(text) {
      sent.push(text);
    },
    async sendInteractiveButtons(card) {
      sent.push(card);
    },
    async sendTemplateMessage() {
      assert.fail();
    },
    async sendList() {
      assert.fail();
    },
    async sendWhatsAppFlow() {
      assert.fail();
    },
    async sendInteractiveListMessage() {
      assert.fail();
    },
  };
  return {
    sent,
    calls,
    send: (text: string, interactiveId?: string) =>
      engine.process(
        {
          text,
          interactiveId,
          userId: "tenant",
          customerId: "customer",
          messageId: "id",
          customerWaId: "contact",
          customerName: "Name",
          phoneNumberId: "account",
          wabaId: "wa",
          timestamp: 1,
        },
        channel,
      ),
  };
}

const pending = {
  flowId: "APPOINTMENT",
  intent: Intent.BOOK_APPOINTMENT,
  revision: "current",
  step: "WAITING_CONFIRMATION",
  data: { userId: "tenant" },
  expiresAt: Date.now() + 60000,
};
test("hi during a request sends a single interactive menu and leaves the step intact", async () => {
  const h = harness([Intent.BOOK_APPOINTMENT, Intent.RESERVE_TABLE], pending);
  await h.send("Hi!");
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.sent, [
    {
      to: "contact",
      bodyText: replies.greeting,
      buttons: ["MENU_BOOK", "MENU_RESERVE"].map((id) => ({
        type: "reply",
        reply: { id, title: id },
      })),
    },
  ]);
});
test("disabled workflows reject typed, button and resumed requests before dispatch", async () => {
  const h = harness([Intent.ORDER_PRODUCT]);
  await h.send("I want an appointment");
  await h.send("", "MENU_RESERVE");
  assert.deepEqual(h.sent, [replies.unavailable, replies.unavailable]);
  assert.deepEqual(h.calls, []);
  const resumed = harness([], pending);
  await resumed.send("yes");
  assert.deepEqual(resumed.sent, [replies.unavailable]);
  assert.deepEqual(resumed.calls, []);
});
test("stale buttons cannot confirm a different request", async () => {
  const h = harness([Intent.BOOK_APPOINTMENT], pending);
  await h.send("Confirm", "CONFIRM_APPT:old");
  await h.send("Confirm", "CONFIRM_APPT:current");
  assert.deepEqual(h.sent, [replies.stale]);
  assert.deepEqual(h.calls, ["resume:BOOK_APPOINTMENT"]);
});
test("legacy modules do not confer unrelated booking permissions", () => {
  assert.equal(offers(["appointments"], Intent.RESERVE_TABLE), false);
  assert.equal(offers(["reservations"], Intent.BOOK_APPOINTMENT), false);
  assert.equal(offers([], Intent.ORDER_PRODUCT), false);
});
test("ambiguous classification never starts a transaction", async () => {
  const h = harness([Intent.BOOK_APPOINTMENT]);
  await h.send("hmm");
  assert.deepEqual(h.calls, ["llm"]);
  assert.equal(h.sent.length, 1);
});
