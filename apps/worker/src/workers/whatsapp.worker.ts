import { CustomerRepository } from "../repository/customer.repository";
import { Worker, Job } from "bullmq";
import { redis } from "../config/redis";
import { prisma } from "../config/prisma";
import type { WhatsAppJobData } from "@sparq/types";

// Services
import { WhatsAppService } from "../services/whatsapp.service";
import { InstagramService } from "../services/instagram.service";
import { LlmService } from "../services/llm.service";

import { buildEngine } from "../workflow/build-engine";
import { IncomingMessage } from "../types/message";

// Billing gate — independent server-side entitlement check
import { checkJobEntitlement } from "../guards/subscription.guard";

// ─── Worker ────────────────────────────────────────────────────────────────────

export function startWhatsAppWorker() {
  console.log("[WhatsApp Worker] Initializing BullMQ worker…");

  const llmService = new LlmService();

  const worker = new Worker<WhatsAppJobData>(
    "whatsapp-messages",
    async (job: Job<WhatsAppJobData>) => {
      const {
        channel = "WHATSAPP",
        pageId,
        messageId,
        phoneNumberId,
        wabaId,
        customerWaId,
        customerName,
        text,
        interactiveId,
        messageType,
        timestamp,
        userId,
      } = job.data;

      console.log(
        `[Worker:${channel}] Job ${job.id} | type: ${messageType ?? "text"}`,
      );

      try {
        // Resolve the owning user first — the worker never trusts
        // subscription state from the job payload.
        const ownerId =
          channel === "INSTAGRAM"
            ? await resolveUserIdByPage(pageId ?? "")
            : await resolveUserId(phoneNumberId);

        if (!messageId || (userId && userId !== ownerId))
          throw new Error("Invalid inbound message scope");

        // ── Subscription gate: block billable work without retry ──
        const gate = await checkJobEntitlement(ownerId, "workflow execution");
        if (!gate.allowed) {
          console.warn(
            `[Worker] Job ${job.id} blocked: ${gate.reason} (plan=${gate.entitlement.plan})`,
          );
          return;
        }

        // ── Customer identity: one record per (business, channel, id) ──
        // Scoped to the owning business — never merged across tenants.
        // WhatsApp stores the wa_id; Instagram stores the raw IGSID.
        const customerRepo = new CustomerRepository();
        const customer = await customerRepo.findOrCreate({
          phone: customerWaId,
          name: customerName || undefined,
          phoneNumberId,
          userId: ownerId,
          channel,
        });

        // ── Inbound history + redelivery dedup ──
        // waMessageId is unique: a P2002 here means this is a retried
        // webhook whose effects already happened — complete, don't retry.
        try {
          await prisma.message.create({
            data: {
              customerId: customer.id,
              userId: ownerId,
              waMessageId: messageId,
              direction: "INBOUND",
              type: mapInboundType(messageType),
              body: text.slice(0, 4000),
              status: "DELIVERED",
            },
          });
        } catch (err: unknown) {
          if (
            typeof err === "object" &&
            err !== null &&
            "code" in err &&
            (err as { code: string }).code === "P2002"
          ) {
            console.log(
              `[Worker] Job ${job.id} is a redelivery of ${messageId} — skipping`,
            );
            return;
          }
          throw err;
        }

        // Build the channel sender for this specific message.
        // WhatsAppService and InstagramService share the ChannelSender
        // surface, so the workflow engine below is channel-blind.
        const logOutbound = (info: {
          to: string;
          type: string;
          body?: string;
        }) => {
          void prisma.message
            .create({
              data: {
                customerId: customer.id,
                userId: ownerId,
                direction: "OUTBOUND",
                type: mapOutboundType(info.type),
                body: info.body?.slice(0, 4000),
                status: "SENT",
              },
            })
            .catch((e) => console.warn("[Worker] outbound log failed:", e));
        };

        const whatsapp =
          channel === "INSTAGRAM"
            ? new InstagramService({
                igUserId: pageId ?? "",
                igsid: customerWaId,
                onSend: logOutbound,
              })
            : new WhatsAppService({
                messageId,
                phoneNumberId,
                wabaId,
                customerWaId,
                customerName,
                text,
                // Best-effort outbound history for the customer timeline.
                onSend: logOutbound,
              });

        // Build the strongly-typed incoming message object
        const incomingMessage: IncomingMessage = {
          customerId: customer.id,
          channel,
          messageId,
          customerWaId,
          customerName,
          phoneNumberId,
          wabaId,
          userId: ownerId,
          text,
          interactiveId,
          messageType: (messageType as any) ?? "text",
          timestamp: timestamp ?? Date.now(),
        };

        // Run the workflow engine — it decides whether to start or resume
        await buildEngine(customer.id, llmService).process(
          incomingMessage,
          whatsapp,
        );
        console.log(`[Worker:${channel}] Job ${job.id} replied OK`);
      } catch (error) {
        const err = error as {
          message?: string;
          response?: { status?: number; data?: unknown };
        };
        // Meta's reason (bad token, missing permission, 24h window, app
        // in dev mode…) lives in response.data — always log it.
        console.error(
          `[Worker:${channel}] Error processing job ${job.id}:`,
          err?.message ?? error,
          err?.response
            ? `| meta=${err.response.status} ${JSON.stringify(err.response.data).slice(0, 500)}`
            : "",
        );
        throw error; // BullMQ will retry according to queue config
      }
    },
    {
      connection: redis,
      concurrency: 15,
      limiter: {
        max: 50, // max 50 jobs
        duration: 1000, // per second (WhatsApp rate limit safe zone)
      },
    },
  );

  worker.on("completed", (job) => {
    console.log(`[Worker] Job ${job.id} completed`);
  });

  worker.on("failed", (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed:`, err.message);
  });

  worker.on("error", (err) => {
    console.error("[Worker] Worker error:", err);
  });

  return worker;
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

function mapInboundType(
  messageType?: string,
): "TEXT" | "INTERACTIVE" | "TEMPLATE" {
  if (messageType === "interactive" || messageType === "button")
    return "INTERACTIVE";
  return "TEXT";
}

function mapOutboundType(
  type: string,
): "TEXT" | "INTERACTIVE" | "TEMPLATE" | "FLOW" {
  if (type === "interactive") return "INTERACTIVE";
  if (type === "template") return "TEMPLATE";
  return "TEXT";
}

// ─── Helper: Resolve userId ────────────────────────────────────────────────────

/**
 * Resolves the SaaS user ID from the WhatsApp phoneNumberId
 * when the API job data doesn't include it directly.
 */
async function resolveUserId(phoneNumberId: string): Promise<string> {
  const integration = await prisma.whatsappIntegration.findFirst({
    where: { phoneNumberId },
    select: { userId: true },
  });

  if (!integration) {
    throw new Error(
      `[Worker] Could not resolve userId for phoneNumberId: ${phoneNumberId}`,
    );
  }

  return integration.userId;
}

/**
 * Instagram equivalent: resolve the owner from the professional
 * account ID the webhook entry arrived on.
 */
async function resolveUserIdByPage(pageId: string): Promise<string> {
  const integration = await prisma.instagramIntegration.findFirst({
    where: { igUserId: pageId },
    select: { userId: true },
  });

  if (!integration) {
    throw new Error(
      `[Worker] Could not resolve userId for Instagram account: ${pageId}`,
    );
  }

  return integration.userId;
}
