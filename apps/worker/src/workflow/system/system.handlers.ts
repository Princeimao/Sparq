import { Intent } from "../../types/intent";
import { WorkflowHandler } from "../../types/handler";
import { WorkflowContext } from "../../types/workflowContext";
import { replies } from "../../templets/replies";
import { sendMenu } from "../greeting/greeting.handler";

abstract class SystemHandler implements WorkflowHandler {
  abstract readonly intents: readonly Intent[];
  readonly module = null;
  abstract start(ctx: WorkflowContext): Promise<void>;
  resume(ctx: WorkflowContext) {
    return this.start(ctx);
  }
}

export class GoodbyeHandler extends SystemHandler {
  readonly intents = [Intent.GOODBYE];
  async start(ctx: WorkflowContext) {
    await ctx.whatsapp.sendTextMessage(replies.goodbye);
  }
}
export class HelpHandler extends SystemHandler {
  readonly intents = [Intent.HELP];
  start(ctx: WorkflowContext) {
    return sendMenu(ctx, replies.help);
  }
}
export class UnknownHandler extends SystemHandler {
  readonly intents = [Intent.UNKNOWN, Intent.GENERAL_INQUIRY];
  start(ctx: WorkflowContext) {
    return sendMenu(ctx, replies.unknown);
  }
}
