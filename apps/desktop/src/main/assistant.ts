import OpenAI from "openai";
import { z } from "zod";

import {
  buildUserPrompt,
  SYSTEM_PROMPT,
  type AssistantSettings,
  type CompanionResponse,
  type ObservationSnapshot,
} from "@screen-buddy/shared";

const responseSchema = z.object({
  shouldRespond: z.boolean(),
  responseType: z.enum(["bubble", "chat"]),
  text: z.string(),
  tone: z.enum(["playful", "gentle", "excited", "teasing"]),
  animation: z.enum(["idle", "talk", "happy", "surprised"]),
  cooldownMs: z.number().int().min(1000).max(60000),
  intent: z.enum(["comment_on_movie", "react_to_typing", "stay_silent"]),
});

function getCompletionContent(completion: unknown): string {
  if (!completion || typeof completion !== "object") {
    throw new Error("Model response is empty or not an object");
  }

  const completionRecord = completion as Record<string, unknown>;
  const choices = completionRecord.choices;

  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error(
      `Model response did not include chat choices. Keys: ${Object.keys(completionRecord).join(", ")}`,
    );
  }

  const firstChoice = choices[0] as
    | {
        finish_reason?: string;
        message?: {
          content?: string | Array<{ type?: string; text?: string }>;
        };
      }
    | undefined;

  const content = firstChoice?.message?.content;

  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    const text = content
      .map((item) => (item?.type === "text" ? item.text ?? "" : ""))
      .join("")
      .trim();

    if (text) {
      return text;
    }
  }

  throw new Error(
    `Model response content was missing or unsupported. finish_reason=${firstChoice?.finish_reason ?? "unknown"}`,
  );
}

function logAssistant(message: string, payload?: Record<string, unknown>): void {
  const prefix = "[assistant]";
  if (payload) {
    console.info(prefix, message, payload);
    return;
  }

  console.info(prefix, message);
}

function normalizeBaseUrl(baseUrl: string | undefined): string {
  const fallback = "https://api.openai.com/v1";

  if (!baseUrl?.trim()) {
    return fallback;
  }

  try {
    const url = new URL(baseUrl);
    if (url.pathname === "/" || url.pathname === "") {
      url.pathname = "/v1";
    }
    return url.toString().replace(/\/$/, "");
  } catch {
    return baseUrl;
  }
}

interface CompanionProvider {
  generate(
    observation: ObservationSnapshot,
    settings: AssistantSettings,
  ): Promise<CompanionResponse>;
}

class MockProvider implements CompanionProvider {
  async generate(
    observation: ObservationSnapshot,
    settings: AssistantSettings,
  ): Promise<CompanionResponse> {
    logAssistant("using mock provider", {
      activeApp: observation.activeApp,
      region: observation.focusedRegionType,
      ocrPreview: observation.ocrText.slice(0, 80),
    });
    const text = observation.ocrText.replace(/\s+/g, " ").slice(0, 90);

    if (!text) {
      return {
        shouldRespond: false,
        responseType: "bubble",
        text: "",
        tone: "gentle",
        animation: "idle",
        cooldownMs: 12000,
        intent: "stay_silent",
      };
    }

    if (observation.focusedRegionType === "movie_subtitle") {
      return {
        shouldRespond: true,
        responseType: "bubble",
        text: settings.spoilerMode
          ? `这句气氛拉满了，我已经开始紧张了。`
          : `这段情绪铺得很满，我先忍住不乱猜后面。`,
        tone: "excited",
        animation: "surprised",
        cooldownMs: 9000,
        intent: "comment_on_movie",
      };
    }

    if (observation.focusedRegionType === "chat_input") {
      return {
        shouldRespond: true,
        responseType: "chat",
        text: `你这句“${text.slice(0, 24)}”已经很有感觉了，要不要我帮你润一下语气？`,
        tone: "teasing",
        animation: "talk",
        cooldownMs: 8000,
        intent: "react_to_typing",
      };
    }

    return {
      shouldRespond: false,
      responseType: "bubble",
      text: "",
      tone: "gentle",
      animation: "idle",
      cooldownMs: 12000,
      intent: "stay_silent",
    };
  }
}

class OpenAIProvider implements CompanionProvider {
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly baseURL: string;

  constructor() {
    this.baseURL = normalizeBaseUrl(process.env.OPENAI_BASE_URL);
    this.client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      baseURL: this.baseURL,
    });
    this.model = process.env.OPENAI_MODEL ?? "gpt-4.1-mini";
    logAssistant("configured openai provider", {
      model: this.model,
      baseURL: this.baseURL,
    });
  }

  async generate(
    observation: ObservationSnapshot,
    settings: AssistantSettings,
  ): Promise<CompanionResponse> {
    logAssistant("starting openai multimodal request", {
      model: this.model,
      activeApp: observation.activeApp,
      region: observation.focusedRegionType,
      ocrPreview: observation.ocrText.slice(0, 120),
      contextWindowSize: observation.contextWindow.length,
      spoilerMode: settings.spoilerMode,
    });
    const completion = await this.client.chat.completions.create({
      model: this.model,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: buildUserPrompt(observation, settings),
            },
            {
              type: "image_url",
              image_url: {
                url: observation.screenSummaryImage,
              },
            },
          ],
        },
      ],
      temperature: 0.8,
    });

    const content = getCompletionContent(completion);
    logAssistant("received openai response", {
      finishReason:
        Array.isArray((completion as { choices?: Array<{ finish_reason?: string }> }).choices) &&
        (completion as { choices?: Array<{ finish_reason?: string }> }).choices?.length
          ? (completion as { choices: Array<{ finish_reason?: string }> }).choices[0]
              ?.finish_reason ?? "unknown"
          : "unknown",
      contentPreview: content.slice(0, 300),
    });
    return responseSchema.parse(JSON.parse(content));
  }
}

export class AssistantCoordinator {
  private readonly primaryProvider: CompanionProvider;
  private readonly fallbackProvider = new MockProvider();
  private readonly providerName: "openai" | "mock";

  constructor() {
    if (process.env.OPENAI_API_KEY) {
      this.primaryProvider = new OpenAIProvider();
      this.providerName = "openai";
    } else {
      this.primaryProvider = this.fallbackProvider;
      this.providerName = "mock";
    }

    logAssistant("assistant coordinator initialized", {
      provider: this.providerName,
      hasApiKey: Boolean(process.env.OPENAI_API_KEY),
      model: process.env.OPENAI_MODEL ?? "gpt-4.1-mini",
    });
  }

  async generateResponse(
    observation: ObservationSnapshot,
    settings: AssistantSettings,
  ): Promise<CompanionResponse> {
    try {
      const response = await this.primaryProvider.generate(observation, settings);
      logAssistant("validated assistant response", {
        provider: this.providerName,
        shouldRespond: response.shouldRespond,
        intent: response.intent,
        textPreview: response.text.slice(0, 120),
      });
      return response;
    } catch (error) {
      console.error("[assistant] provider failed, falling back to mock", {
        provider: this.providerName,
        error:
          error instanceof Error
            ? {
                name: error.name,
                message: error.message,
              }
            : String(error),
      });
      return this.fallbackProvider.generate(observation, settings);
    }
  }
}
