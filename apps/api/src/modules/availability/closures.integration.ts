// Run with tsx --test against a migrated disposable PostgreSQL database.
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../../config/prisma";
import { createBooking, dayAvailability } from "../bookings/booking.service";
import { dayWindow, saveClosure, timeOffSchema } from "./closures";

test("whole local days include daylight saving changes", () => {
  for (const [date, hours] of [
    ["2026-03-08", 23],
    ["2026-11-01", 25],
  ] as const) {
    const { dayStart, dayEnd } = dayWindow(date, "America/New_York");
    assert.equal(+dayEnd - +dayStart, hours * 3600000);
  }
});

test("closures block only their tenant and serialize with new bookings", async () => {
  const userId = randomUUID();
  const other = randomUUID();
  try {
    for (const id of [userId, other]) {
      await prisma.user.create({ data: { id, email: id + "@example.invalid" } });
      await prisma.businessProfile.create({ data: { userId: id, timezone: "Asia/Kolkata" } });
    }
    const service = await prisma.service.create({ data: { userId, name: "Test", duration: 30 } });
    const staff = await prisma.staff.create({ data: { userId: other, name: "Test provider" } });
    const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const holiday = { everyone: true, startDate: date, endDate: date, reason: "Closed" };
    const slots = async () => (await dayAvailability(userId, service.id, date)).slots;
    const before = await slots();
    assert.ok(before.length);
    const book = () =>
      createBooking(userId, {
        serviceId: service.id,
        customerName: "Test",
        customerPhone: "1234567890",
        startTime: before[0].start,
      });
    assert.equal(timeOffSchema.safeParse({ ...holiday, staffId: staff.id }).success, false);
    await assert.rejects(saveClosure(userId, { ...holiday, everyone: false, staffId: staff.id }), {
      statusCode: 404,
    });
    await saveClosure(other, holiday);
    assert.deepEqual(await slots(), before);
    const team = await prisma.service.create({
      data: {
        userId,
        name: "Shared service",
        duration: 30,
        assignmentMode: "CUSTOMER_CHOICE",
        staff: {
          create: [
            { userId, name: "One" },
            { userId, name: "Two" },
          ],
        },
      },
      include: { staff: true },
    });
    const [one, two] = team.staff;
    const leave = await saveClosure(userId, { startDate: date, endDate: date, staffId: one!.id });
    const remaining = (await dayAvailability(userId, team.id, date)).slots;
    assert.ok(remaining.length);
    assert.ok(remaining.every((s) => s.options.length === 1 && s.options[0]?.id === two!.id));
    await prisma.timeOff.delete({ where: { id: leave.id } });
    const block = await saveClosure(userId, holiday);
    assert.equal(block.startDate.toISOString().slice(11), "18:30:00.000Z");
    assert.deepEqual(await slots(), []);
    await assert.rejects(book(), { statusCode: 409 });
    await assert.rejects(saveClosure(userId, holiday), { statusCode: 409 });
    await prisma.timeOff.delete({ where: { id: block.id } });
    assert.deepEqual(await slots(), before);
    const results = await Promise.allSettled([book(), saveClosure(userId, holiday)]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const failure = results.find((r) => r.status === "rejected");
    assert.equal(failure?.reason.statusCode, 409);
    assert.ok(!(await slots()).some((s) => s.start === before[0].start));
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [userId, other] } } });
    await prisma.$disconnect();
  }
});
