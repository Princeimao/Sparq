import { buildEngine } from "../../workflow/build-engine";
import type { ChannelSender } from "../../types/channel";
// Run explicitly against a migrated disposable database with tsx.
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../../config/prisma";
import { OrderRepository } from "../../repository/order.repository";
import { BookingRepository } from "../../repository/booking.repository";
import { Intent } from "../../types/intent";
import { SqlConversationStore, activeKey } from "./sql.conversation.store";
import { getBusinessCapabilities } from "../business-capabilities";

test("PostgreSQL confirmation races and tenant isolation", async () => {
  const userId = randomUUID();
  const other = randomUUID();
  try {
    for (const id of [userId, other]) {
      await prisma.user.create({
        data: { id, email: id + "@example.invalid" },
      });
    }
    const customer = await prisma.customer.create({
      data: { userId, phone: "test" },
    });
    const customerId = customer.id;
    const key = activeKey(customerId);
    const product = await prisma.product.create({
      data: { name: "Test product", userId, price: 10, stock: 3 },
    });
    const store = new SqlConversationStore(prisma, customerId);
    assert.equal(
      (await getBusinessCapabilities(prisma, userId)).enabled.size,
      0,
    );
    await prisma.businessProfile.create({
      data: { userId, enabledModules: ["products", "bookings"] },
    });
    assert.deepEqual(
      [...(await getBusinessCapabilities(prisma, userId)).enabled],
      [Intent.ORDER_PRODUCT],
    );
    await store.set(key, {
      flowId: "ORDER",
      intent: Intent.ORDER_PRODUCT,
      step: "WAITING_ORDER_CONFIRMATION",
      expiresAt: Date.now() + 60000,
      data: {
        customerId,
        userId,
        selectedProductId: product.id,
        quotedPrice: product.price,
        collectedDetails: {
          address_line1: "A",
          city: "B",
          state: "C",
          pincode: "123456",
        },
      },
    });
    const state = (await store.get(key))!;
    const orders = new OrderRepository();
    const msg = {
      userId,
      customerId,
      messageId: "1",
      customerWaId: "test",
      customerName: "Test",
      phoneNumberId: "1",
      wabaId: "1",
      text: "yes",
      timestamp: 1,
    };
    assert.equal(
      await orders.createChecked({ ...msg, userId: other }, state),
      null,
    );
    await prisma.product.update({
      where: { id: product.id },
      data: { price: 20 },
    });
    assert.equal(await orders.createChecked(msg, state), null);
    await prisma.product.update({
      where: { id: product.id },
      data: { price: 10 },
    });
    await assert.rejects(
      orders.createChecked(msg, { ...state, revision: randomUUID() }),
    );
    assert.equal(
      (await prisma.product.findUniqueOrThrow({ where: { id: product.id } }))
        .stock,
      3,
    );
    assert.equal(await prisma.address.count({ where: { customerId } }), 0);
    const results = await Promise.allSettled([
      orders.createChecked(msg, state),
      orders.createChecked(msg, state),
    ]);
    assert.equal(
      results.filter((r) => r.status === "fulfilled").length,
      1,
      JSON.stringify(results),
    );
    assert.equal(await prisma.order.count({ where: { userId } }), 1);
    assert.equal(await prisma.address.count({ where: { customerId } }), 1);
    assert.equal(
      (await prisma.product.findUniqueOrThrow({ where: { id: product.id } }))
        .stock,
      2,
    );

    const service = await prisma.service.create({
      data: { name: "Test appointment", userId, duration: 30 },
    });
    assert.deepEqual(
      [...(await getBusinessCapabilities(prisma, userId)).enabled],
      [Intent.ORDER_PRODUCT, Intent.BOOK_APPOINTMENT],
    );
    const next = new SqlConversationStore(prisma, customerId);
    assert.equal(await next.get(key), null);
    await next.set(key, {
      flowId: "APPOINTMENT",
      intent: Intent.BOOK_APPOINTMENT,
      step: "WAITING_CONFIRMATION",
      expiresAt: Date.now() + 60000,
      data: { userId, selectedServiceId: service.id },
    });
    await assert.rejects(orders.createChecked(msg, state));
    const pending = (await next.get(key))!;
    const bookings = new BookingRepository();
    const startTime = new Date(Date.now() + 86400000);
    const endTime = new Date(startTime.getTime() + 1800000);
    const confirm = () =>
      bookings.createChecked(
        pending,
        {
          user: { connect: { id: userId } },
          customer: { connect: { id: customerId } },
          service: { connect: { id: service.id } },
          customerName: "Test",
          customerPhone: customer.phone,
          startTime,
          endTime,
        },
        { ownerIds: [], startTime, endTime, bufferMinutes: 0 },
      );
    const holiday = await prisma.timeOff.create({
      data: { userId, startDate: startTime, endDate: endTime },
    });
    await assert.rejects(confirm(), /SLOT_TAKEN/);
    await prisma.timeOff.delete({ where: { id: holiday.id } });
    const race = await Promise.allSettled([confirm(), confirm()]);
    assert.equal(
      race.filter((r) => r.status === "fulfilled").length,
      1,
      JSON.stringify(race),
    );
    assert.equal(await prisma.booking.count({ where: { userId } }), 1);
    assert.equal(
      await prisma.conversationState.count({
        where: { customerId, step: "COMPLETED" },
      }),
      2,
    );

    // Use the actual production handlers, rebuilding the store for each message.
    const responses: string[] = [];
    const actions: string[][] = [];
    const sender: ChannelSender = {
      async sendTextMessage(text) {
        responses.push(typeof text === "string" ? text : text.body);
      },
      async sendInteractiveButtons(card) {
        actions.push(card.buttons.map((b) => b.reply.id));
      },
      async sendInteractiveListMessage() {
        assert.fail();
      },
      async sendList() {
        assert.fail();
      },
      async sendTemplateMessage() {
        assert.fail();
      },
      async sendWhatsAppFlow() {
        assert.fail();
      },
    };
    const send = (text: string, interactiveId?: string) =>
      buildEngine(customerId, {
        async parseIntent() {
          assert.fail();
        },
      }).process(
        { ...msg, text, messageId: randomUUID(), interactiveId },
        sender,
      );
    await send("hi");
    assert.deepEqual(actions.pop(), ["MENU_ORDER", "MENU_BOOK"]);
    assert.equal(responses.length, 0);
    await send("reserve a table");
    assert.match(responses.pop()!, /does not offer/);
    await send("order Test product");
    assert.equal(actions.pop()?.[0], product.id);
    await send("Order Now", product.id);
    const confirmId = actions.pop()?.[0];
    assert.match(confirmId!, /^CONFIRM_ADDRESS:/);
    await send("hi");
    await send("Yes", confirmId);
    assert.match(responses.pop()!, /Order received/);
    await send("Yes", confirmId);
    assert.equal(await prisma.order.count({ where: { userId } }), 2);
    assert.equal(
      await prisma.conversationState.count({
        where: { customerId, step: "COMPLETED" },
      }),
      3,
    );
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [userId, other] } } });
    await prisma.$disconnect();
  }
});
