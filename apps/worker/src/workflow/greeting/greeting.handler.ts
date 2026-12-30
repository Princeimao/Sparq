import { Intent } from "../../types/intent";
import { WorkflowHandler } from "../../types/handler";
import { WorkflowContext } from "../../types/workflowContext";
import { replies } from "../../templets/replies";

export async function sendMenu(ctx: WorkflowContext, bodyText: string) {
  const menu = ctx.menu ?? [];
  if (!menu.length) {
    await ctx.whatsapp.sendTextMessage(replies.empty);
    return;
  }
  await ctx.whatsapp.sendInteractiveButtons({
    to: ctx.message.customerWaId,
    bodyText,
    buttons: menu.map(({ buttonId, title }) => ({
      type: "reply" as const,
      reply: { id: buttonId, title },
    })),
  });
}

export class GreetingHandler implements WorkflowHandler {
  readonly intents = [Intent.GREETING] as const;
  readonly module = null;
  start(ctx: WorkflowContext) {
    return sendMenu(ctx, replies.greeting);
  }
  resume(ctx: WorkflowContext) {
    return this.start(ctx);
  }
}
