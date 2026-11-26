import {
  createPartFromFunctionResponse,
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
} from '@google/genai';
import type { MenuFixture, StoredOrder } from '../types/domain';
import {
  getAverageOrderValue,
  getBestSellingOption,
  getCouponUsageCount,
  getOrdersByDate,
  getRevenueByPaymentMethod,
  getTotalOrders,
  getTotalRevenue,
} from './statsTools';

export const GEMINI_MODEL = 'gemini-2.5-flash';
export const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
] as const;
const MAX_TOOL_ROUNDS = 6;

let cachedWorkingModel: string | null = null;

export function resetGeminiModelCache(): void {
  cachedWorkingModel = null;
}

export const SALES_ASSISTANT_SYSTEM_INSTRUCTION = [
  'You are the Breakfast Builder Sales Assistant for restaurant staff.',
  'Answer staff questions clearly and concisely in English, or in Bangla (Bengali) if the user writes in Bangla or asks for Bangla.',
  'Use ONLY the outputs returned by the declared analytics tools. Never fabricate, estimate, or guess any order counts, revenue numbers, dates, item quantities, or coupon counts.',
  'All revenue and average order values returned by tools are in BDT, and all order dates use the Asia/Dhaka (UTC+6) timezone.',
  'If the user asks for information that is not stored in order records or cannot be answered by the available tools (such as customer names, customer identities like "Who is our best customer?", phone numbers, addresses, or staff schedules), explicitly state that customer identities and those details are not stored in order records, and NEVER invent a name or value.',
].join(' ');

export const SALES_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'getTotalOrders',
    description: 'Returns the total number of stored breakfast orders.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getTotalRevenue',
    description: 'Returns the total payable revenue in BDT across all stored orders.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getBestSellingOption',
    description:
      'Returns the best-selling menu option across all stored orders by total sold units (line qty * option qty).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getRevenueByPaymentMethod',
    description:
      'Returns total payable revenue in BDT grouped by payment method (card, bkash, cash).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getAverageOrderValue',
    description: 'Returns the average payable order value in BDT.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getCouponUsageCount',
    description:
      'Returns how many orders actually had a discount applied for the given coupon code (e.g. MORNING15 or C1). Rejected attempts are excluded.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        couponCode: {
          type: Type.STRING,
          description: 'The promo or coupon code to check, such as MORNING15.',
        },
      },
      required: ['couponCode'],
    },
  },
  {
    name: 'getOrdersByDate',
    description:
      'Returns order count and total payable revenue in BDT for a specific YYYY-MM-DD date in Asia/Dhaka (UTC+6).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: 'Date in YYYY-MM-DD format (Asia/Dhaka timezone).',
        },
      },
      required: ['date'],
    },
  },
];

export function executeStatsTool(
  name: string,
  args: Record<string, unknown> | undefined,
  orders: StoredOrder[],
  menu: MenuFixture,
): Record<string, unknown> {
  switch (name) {
    case 'getTotalOrders':
      return getTotalOrders(orders);
    case 'getTotalRevenue':
      return getTotalRevenue(orders);
    case 'getBestSellingOption':
      return getBestSellingOption(orders, menu);
    case 'getRevenueByPaymentMethod':
      return getRevenueByPaymentMethod(orders);
    case 'getAverageOrderValue':
      return getAverageOrderValue(orders);
    case 'getCouponUsageCount': {
      const couponCode =
        typeof args?.couponCode === 'string' ? args.couponCode : '';
      return getCouponUsageCount(orders, couponCode);
    }
    case 'getOrdersByDate': {
      const date = typeof args?.date === 'string' ? args.date : '';
      return getOrdersByDate(orders, date);
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export interface ChatTurnMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface SalesAssistantResult {
  reply: string;
  toolsUsed: string[];
}

export interface GenAIClientLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: Content[];
      config?: Record<string, unknown>;
    }) => Promise<GenerateContentResponse>;
  };
}

export function mapGeminiErrorToMessage(error: unknown): string {
  const errObj =
    typeof error === 'object' && error !== null
      ? (error as {
          status?: number;
          code?: number | string;
          message?: string;
        })
      : null;

  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const message =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(error);
  const lower = message.toLowerCase();

  if (
    status === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return 'Gemini API rate limit or quota exceeded (429). Please wait a moment and try again.';
  }

  if (
    status === 401 ||
    status === 403 ||
    (status === 400 && lower.includes('api key')) ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  ) {
    return 'Invalid or unauthorized Gemini API key. Check your VITE_GEMINI_API_KEY configuration.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('fetch failed')
  ) {
    return 'Network error while contacting Gemini. Check your internet connection and try again.';
  }

  if (status === 404 || lower.includes('not_found')) {
    return 'Configured Gemini model is currently unavailable (404).';
  }

  if (status === 503 || lower.includes('unavailable') || lower.includes('high demand')) {
    return 'Gemini service is temporarily experiencing high demand (503). Please try again in a moment.';
  }

  if (status === 400) {
    return 'Gemini rejected the request (400). Please check your API key and prompt.';
  }

  return 'Unable to reach Sales Assistant right now. Please try again.';
}

function isModelUnavailableOrBusy(error: unknown): boolean {
  const errObj =
    typeof error === 'object' && error !== null
      ? (error as { status?: number; message?: string })
      : null;
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const lower = (errObj?.message ?? '').toLowerCase();
  return (
    status === 404 ||
    status === 503 ||
    lower.includes('not_found') ||
    lower.includes('no longer available') ||
    lower.includes('high demand')
  );
}

export async function askSalesAssistant(
  question: string,
  orders: StoredOrder[],
  menu: MenuFixture,
  history: ChatTurnMessage[] = [],
  options?: {
    apiKey?: string;
    client?: GenAIClientLike;
  },
): Promise<SalesAssistantResult> {
  const apiKey =
    options?.apiKey !== undefined
      ? options.apiKey
      : (import.meta.env.VITE_GEMINI_API_KEY as string | undefined);

  if (!options?.client && (!apiKey || apiKey.trim().length === 0)) {
    throw new Error(
      'Missing Gemini API key. Add VITE_GEMINI_API_KEY to .env.local and restart the app.',
    );
  }

  const client: GenAIClientLike =
    options?.client ?? new GoogleGenAI({ apiKey: apiKey!.trim() });

  const contents: Content[] = [
    ...history.map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: question }],
    },
  ];

  const toolsUsed: string[] = [];
  const defaultOrder = [GEMINI_MODEL, ...FALLBACK_GEMINI_MODELS];
  const candidateModels =
    !options?.client && cachedWorkingModel
      ? [
          cachedWorkingModel,
          ...defaultOrder.filter((m) => m !== cachedWorkingModel),
        ]
      : defaultOrder;
  let modelIndex = 0;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      let response: GenerateContentResponse | undefined;
      while (modelIndex < candidateModels.length) {
        const activeModel = candidateModels[modelIndex];
        try {
          response = await client.models.generateContent({
            model: activeModel,
            contents,
            config: {
              systemInstruction: SALES_ASSISTANT_SYSTEM_INSTRUCTION,
              tools: [{ functionDeclarations: SALES_TOOL_DECLARATIONS }],
            },
          });
          if (!options?.client) {
            cachedWorkingModel = activeModel;
          }
          break;
        } catch (err) {
          if (
            isModelUnavailableOrBusy(err) &&
            modelIndex < candidateModels.length - 1
          ) {
            if (!options?.client && cachedWorkingModel === activeModel) {
              cachedWorkingModel = null;
            }
            modelIndex += 1;
            continue;
          }
          throw err;
        }
      }

      if (!response) {
        throw new Error('No Gemini model succeeded.');
      }

      const functionCalls = response.functionCalls;
      if (!functionCalls || functionCalls.length === 0) {
        const replyText = response.text?.trim();
        return {
          reply:
            replyText && replyText.length > 0
              ? replyText
              : 'I could not generate a response from the tool outputs.',
          toolsUsed,
        };
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      } else {
        contents.push({
          role: 'model',
          parts: functionCalls.map((fc) => ({ functionCall: fc })),
        });
      }

      const responseParts: Part[] = functionCalls.map((fc) => {
        const toolName = fc.name ?? '';
        toolsUsed.push(toolName);
        const toolOutput = executeStatsTool(toolName, fc.args, orders, menu);
        return createPartFromFunctionResponse(
          fc.id ?? toolName,
          toolName,
          toolOutput,
        );
      });

      contents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    return {
      reply:
        'Stopped after maximum tool-calling rounds. Please try asking a more specific question.',
      toolsUsed,
    };
  } catch (error) {
    throw new Error(mapGeminiErrorToMessage(error));
  }
}
