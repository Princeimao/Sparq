import { localMidnightUtc } from "@sparq/booking";
import { acquireAdvisoryLock, assertResourceOwned, assertStaffOwned } from "../../lib/tenant";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../middleware/errorHandler";
import { z } from "zod";

const dateOrInstant = z.union([z.string().date(), z.string().datetime()]);
export const timeOffSchema = z
  .object({
    everyone: z.boolean().optional(),
    staffId: z.string().cuid().optional(),
    resourceId: z.string().cuid().optional(),
    startDate: dateOrInstant,
    endDate: dateOrInstant,
    reason: z.string().trim().max(300).optional(),
  })
  .refine((v) => [v.everyone, v.staffId, v.resourceId].filter(Boolean).length === 1, {
    message: "Choose everyone, one provider or one resource",
  })
  .refine((v) => (v.startDate.length === 10) === (v.endDate.length === 10), {
    message: "Both dates must use the same format",
  });

export function dayWindow(day: string, tz: string) {
  const next = new Date(Date.parse(day + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  return { dayStart: new Date(localMidnightUtc(day, tz)), dayEnd: new Date(localMidnightUtc(next, tz)) };
}

// All-day inputs include the final local date. Store half-open UTC intervals.
export async function saveClosure(userId: string, input: z.infer<typeof timeOffSchema>) {
  const { staffId, resourceId, startDate, endDate, reason } = input;
  if (staffId) await assertStaffOwned(userId, staffId);
  if (resourceId) await assertResourceOwned(userId, resourceId);
  const tz =
    (await prisma.businessProfile.findUnique({ where: { userId }, select: { timezone: true } }))
      ?.timezone || "Asia/Kolkata";
  const start = startDate.length === 10 ? dayWindow(startDate, tz).dayStart : new Date(startDate);
  const end = endDate.length === 10 ? dayWindow(endDate, tz).dayEnd : new Date(endDate);
  if (!(end > start)) throw new ApiError(422, "The end must follow the start.");
  return prisma.$transaction(async (tx) => {
    await acquireAdvisoryLock(tx, "booking:" + userId);
    const scope = { userId, staffId: staffId ?? null, resourceId: resourceId ?? null };
    if (
      await tx.timeOff.findFirst({ where: { ...scope, startDate: { lt: end }, endDate: { gt: start } } })
    )
      throw new ApiError(409, "A closure already covers part of this period.");
    const conflicts = await tx.booking.count({
      where: {
        userId,
        status: { notIn: ["CANCELLED", "NO_SHOW", "COMPLETED"] },
        startTime: { lt: end },
        endTime: { gt: start },
        ...(input.everyone ? {} : { allocations: { some: staffId ? { staffId } : { resourceId } } }),
      },
    });
    if (conflicts)
      throw new ApiError(
        409,
        `This period includes ${conflicts} active booking(s). Move or cancel them first.`,
      );
    return tx.timeOff.create({
      data: { ...scope, startDate: start, endDate: end, reason },
      include: {
        staff: { select: { id: true, name: true } },
        resource: { select: { id: true, name: true } },
      },
    });
  });
}
