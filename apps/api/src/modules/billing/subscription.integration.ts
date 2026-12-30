// Run with tsx --test against a migrated disposable PostgreSQL database.
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../../config/prisma";
import { getOrCreateDbSubscription } from "./billing.service";

test("concurrent first visits create one plan and preserve later upgrades", async () => {
  const userId = randomUUID();
  try {
    await prisma.user.create({ data: { id: userId, email: userId + "@example.invalid" } });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => getOrCreateDbSubscription(userId)),
    );
    assert.equal(new Set(results.map((row) => row.id)).size, 1);
    assert.equal(results[0]?.plan, "FREE");
    await prisma.subscription.update({ where: { userId }, data: { plan: "PRO" } });
    assert.equal((await getOrCreateDbSubscription(userId)).plan, "PRO");
  } finally {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  }
});
