import { Intent } from "../types/intent";
import type { Prisma } from "@sparq/database/dist/generated/prisma/client";

export function offers(modules: string[], intent: Intent) {
  switch (intent) {
    case Intent.ORDER_PRODUCT:
      return modules.includes("products") || modules.includes("orders");
    case Intent.BOOK_APPOINTMENT:
      return modules.includes("bookings") || modules.includes("appointments");
    case Intent.RESERVE_TABLE:
      return modules.includes("bookings") || modules.includes("reservations");
    default:
      return false;
  }
}

// Authorization must reflect changes made since the last message.
export async function getBusinessCapabilities(
  db: Prisma.TransactionClient,
  userId: string,
) {
  const profile = await db.businessProfile.findUnique({
    where: { userId },
    select: { enabledModules: true, businessName: true },
  });
  const modules = profile?.enabledModules ?? [];
  const enabled = new Set<Intent>();
  if (
    offers(modules, Intent.ORDER_PRODUCT) &&
    (await db.product.findFirst({
      where: { userId, stock: { gt: 0 } },
      select: { id: true },
    }))
  )
    enabled.add(Intent.ORDER_PRODUCT);
  if (
    offers(modules, Intent.BOOK_APPOINTMENT) &&
    (await db.service.findFirst({
      where: { userId, requiresPartySize: false },
      select: { id: true },
    }))
  )
    enabled.add(Intent.BOOK_APPOINTMENT);
  if (offers(modules, Intent.RESERVE_TABLE)) {
    const service = await db.service.findFirst({
      where: { userId, requiresPartySize: true },
      orderBy: { createdAt: "asc" },
      select: { resourceLinks: { select: { resourceId: true } } },
    });
    const ids = service?.resourceLinks.map((link) => link.resourceId);
    if (
      service &&
      (await db.resource.findFirst({
        where: {
          userId,
          isActive: true,
          kind: "TABLE",
          ...(ids?.length ? { id: { in: ids } } : {}),
        },
        select: { id: true },
      }))
    )
      enabled.add(Intent.RESERVE_TABLE);
  }
  return { businessName: profile?.businessName ?? undefined, enabled };
}
