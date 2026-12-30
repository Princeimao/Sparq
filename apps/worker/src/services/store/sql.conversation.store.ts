import { randomUUID } from "node:crypto";
import type { Prisma } from "@sparq/database/dist/generated/prisma/client";
import type { ConversationState } from "../../types/conversationState";
import type { ConversationStore } from "./conversation.store";
import { offers } from "../business-capabilities";

type Db = Prisma.TransactionClient;

// One instance per inbound job. The customer PK is unique across tenants and
// channels. A single active row per customer is enforced by the SQL primary key.
// A revision prevents late messages from overwriting a newer step.
export class SqlConversationStore implements ConversationStore {
  revision?: string;
  constructor(
    private db: Db,
    private customerId: string,
  ) {}

  async get(key: string) {
    const row = await this.db.conversationState.findUnique({
      where: { id: key, customerId: this.customerId },
    });
    if (!row) {
      this.revision = undefined;
      return null;
    }
    const state = row.contextData as unknown as ConversationState;
    if (!state?.revision) throw new Error("Invalid conversation state");
    this.revision = state.revision;
    if (state.expiresAt <= Date.now()) {
      await this.delete(key);
      return null;
    }
    return state;
  }

  private current(key: string) {
    if (!this.revision) throw new Error("Missing conversation revision");
    return {
      id: key,
      customerId: this.customerId,
      contextData: { path: ["revision"], equals: this.revision },
    };
  }

  async set(key: string, state: ConversationState) {
    const revision = randomUUID();
    const contextData = JSON.parse(JSON.stringify({ ...state, revision }));
    const data = { contextData, lastMessageAt: new Date() };
    if (!this.revision) {
      await this.db.conversationState.create({
        data: { ...data, id: key, customerId: this.customerId },
      });
    } else {
      await this.db.conversationState.update({
        where: this.current(key),
        data,
      });
    }
    this.revision = revision;
  }

  async delete(key: string) {
    if (!this.revision) return;
    await this.db.conversationState.update({
      where: this.current(key),
      data: { id: this.revision, step: "CANCELLED", lastMessageAt: new Date() },
    });
    this.revision = undefined;
  }
}

// Move the active row to its unique confirmation ID inside the same transaction
// as the business write. A rollback restores the active conversation. A second
// confirmation cannot consume this revision, even after a new flow starts.
export async function completeRequest(
  tx: Db,
  state: ConversationState,
  customerId: string,
  userId: string,
  result: { orderId: string } | { bookingId: string },
) {
  if (!state.revision || state.data.userId !== userId)
    throw new Error("Invalid request scope");
  const profile = await tx.businessProfile.findUnique({
    where: { userId },
    select: { enabledModules: true },
  });
  if (!offers(profile?.enabledModules ?? [], state.intent))
    throw new Error("Service disabled");
  await tx.conversationState.update({
    where: {
      id: activeKey(customerId),
      customerId,
      customer: { userId },
      contextData: { path: ["revision"], equals: state.revision },
    },
    data: {
      id: state.revision,
      step: "COMPLETED",
      lastMessageAt: new Date(),
      ...("orderId" in result ? result : {}),
      contextData: JSON.parse(JSON.stringify({ ...state, ...result })),
    },
  });
}

export function activeKey(customerId: string) {
  return "active:" + customerId;
}
