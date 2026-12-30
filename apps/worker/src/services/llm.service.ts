import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { env } from "../config/env";
import { intentClassificationPrompt } from "../templets/intentPrompt";
import { Intent } from "../types/intent";
import { LLMResponse } from "../types/llm";
import { extractJson, IntentParseSchema } from "../schema/llm.schema";

export class LlmService {
  private model?: ChatGoogleGenerativeAI;
  constructor() {
    const apiKey = env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (apiKey)
      this.model = new ChatGoogleGenerativeAI({
        apiKey,
        model: "gemini-2.5-flash",
        maxOutputTokens: 512,
        temperature: 0,
      });
  }

  async parseIntent(message: string): Promise<LLMResponse> {
    const unknown = {
      intent: Intent.UNKNOWN,
      confidence: 0,
      needsSelection: false,
      entities: {},
    };
    if (!this.model || !message.trim() || message.length > 500) return unknown;
    try {
      const response = await this.model.invoke([
        { role: "system", content: intentClassificationPrompt },
        { role: "user", content: message },
      ]);
      const parsed = IntentParseSchema.parse(
        extractJson(response.content as string),
      );
      const { productQuery, serviceQuery } = parsed.entities;
      for (const query of [productQuery, serviceQuery]) {
        if (query && !message.includes(query)) return unknown;
      }
      return {
        ...parsed,
        intent: parsed.intent as Intent,
        entities: {
          productQuery: productQuery ?? undefined,
          serviceQuery: serviceQuery ?? undefined,
        },
      };
    } catch {
      return unknown;
    }
  }
}
