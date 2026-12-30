import type { ConversationState } from "../types/conversationState";
import { completeRequest } from "../services/store/sql.conversation.store";
import { Prisma } from "@sparq/database/dist/generated/prisma/client";
import { BaseRepository } from "./base.repository";

function advisoryLockKey(scope: string): bigint {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < scope.length; i++) {
    hash ^= BigInt(scope.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return BigInt.asIntN(64, hash);
}

export interface AllocationInput {
  staffId?: string;
  resourceId?: string;
  role?: string;
}

export class BookingRepository extends BaseRepository {
  /**
   * Overlap-checked creation inside a transaction guarded by a
   * transaction-scoped advisory lock — concurrent confirmations for the
   * same scope can't double-book the same provider or resource.
   */
  async createChecked(
    state: ConversationState,
    data: Prisma.BookingCreateInput,
    clashes: {
      ownerIds: string[];
      startTime: Date;
      endTime: Date;
      bufferMinutes: number;
    },
  ) {
    const userId = data.user.connect?.id;
    const customerId = data.customer?.connect?.id;
    const serviceId = data.service?.connect?.id;
    if (
      !userId ||
      !customerId ||
      !serviceId ||
      serviceId !== state.data.selectedServiceId
    )
      throw new Error("Invalid booking scope");
    return this.prisma.$transaction(async (tx) => {
      // Lock across services and midnight boundaries for shared resources.
      const scope = "booking:" + userId;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${advisoryLockKey(scope)})`;
      // Coordinate with the dashboard's existing per-service lock as well.
      const apiScope = `booking:${serviceId}:${clashes.startTime.toISOString().slice(0, 10)}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${advisoryLockKey(apiScope)})`;
      await tx.service.findUniqueOrThrow({
        where: {
          id: serviceId,
          userId,
          requiresPartySize: data.partySize != null,
        },
      });
      if (data.partySize != null) {
        if (!state.data.tableId) throw new Error("Missing table");
        await tx.resource.findUniqueOrThrow({
          where: {
            id: state.data.tableId,
            userId,
            isActive: true,
            kind: "TABLE",
            OR: [{ capacity: null }, { capacity: { gte: data.partySize } }],
          },
        });
      }

      const pad = clashes.bufferMinutes * 60_000;
      const blocked=await tx.timeOff.findFirst({where:{
        userId,startDate:{lt:new Date(clashes.endTime.getTime()+pad)},endDate:{gt:clashes.startTime},
        OR:[{staffId:null,resourceId:null},{staffId:{in:clashes.ownerIds}},{resourceId:{in:clashes.ownerIds}}]
      },select:{id:true}});
      if(blocked) throw new Error("SLOT_TAKEN");
      // Unassigned appointments still occupy their service's time slot.
      for (const ownerId of clashes.ownerIds.length
        ? clashes.ownerIds
        : [null]) {
        const clash = await tx.booking.findFirst({
          where: {
            userId,
            status: { notIn: ["CANCELLED"] },
            startTime: { lt: new Date(clashes.endTime.getTime() + pad) },
            endTime: { gt: new Date(clashes.startTime.getTime() - pad) },
            ...(ownerId
              ? {
                  allocations: {
                    some: {
                      OR: [{ staffId: ownerId }, { resourceId: ownerId }],
                    },
                  },
                }
              : { serviceId }),
          },
          select: { id: true },
        });
        if (clash) throw new Error("SLOT_TAKEN");
      }
      const booking = await tx.booking.create({ data });
      await completeRequest(tx, state, customerId, userId, {
        bookingId: booking.id,
      });
      return booking;
    });
  }

  /** Busy periods for a set of owners inside a window (for availability). */
  async findBusy(
    userId: string,
    ownerIds: string[],
    windowStart: Date,
    windowEnd: Date,
  ) {
    if (ownerIds.length === 0) return [];
    const rows = await this.prisma.booking.findMany({
      where: {
        userId,
        status: { notIn: ["CANCELLED"] },
        startTime: { lt: windowEnd },
        endTime: { gt: windowStart },
        allocations: {
          some: {
            OR: [
              { staffId: { in: ownerIds } },
              { resourceId: { in: ownerIds } },
            ],
          },
        },
      },
      select: {
        startTime: true,
        endTime: true,
        allocations: { select: { staffId: true, resourceId: true } },
      },
    });
    const busy: { ownerId: string; startTime: Date; endTime: Date }[] = [];
    for (const r of rows) {
      for (const a of r.allocations) {
        const ownerId = a.staffId ?? a.resourceId;
        if (ownerId && ownerIds.includes(ownerId)) {
          busy.push({ ownerId, startTime: r.startTime, endTime: r.endTime });
        }
      }
    }
    return busy;
  }
}
