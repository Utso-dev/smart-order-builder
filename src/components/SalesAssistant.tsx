import { useState, type FormEvent } from 'react';
import {
  askSalesAssistant,
  type ChatTurnMessage,
  type SalesAssistantResult,
} from '../assistant/geminiService';
import type { MenuFixture, StoredOrder } from '../types/domain';

interface UiChatMessage extends ChatTurnMessage {
  id: string;
  toolsUsed?: string[];
}

interface SalesAssistantProps {
  orders: StoredOrder[];
  menu: MenuFixture;
  askFn?: (
    question: string,
    orders: StoredOrder[],
    menu: MenuFixture,
    history: ChatTurnMessage[],
  ) => Promise<SalesAssistantResult>;
}

const QUICK_QUESTIONS = [
  'Total orders and revenue?',
  'What is our best-selling option?',
  'Revenue by payment method?',
  'How many times was MORNING15 applied?',
  'Orders on 2026-11-20?',
  'Who is our best customer?',
];

export function SalesAssistant({
  orders,
  menu,
  askFn = askSalesAssistant,
}: SalesAssistantProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitQuestion(rawQuestion: string): Promise<void> {
    const question = rawQuestion.trim();
    if (!question || isLoading) return;

    const historySnapshot: ChatTurnMessage[] = messages.map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const userMsg: UiChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: question,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setError(null);
    setIsLoading(true);

    try {
      const result = await askFn(question, orders, menu, historySnapshot);
      const assistantMsg: UiChatMessage = {
        id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: result.reply,
        toolsUsed: result.toolsUsed,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach Sales Assistant right now.',
      );
    } finally {
      setIsLoading(false);
    }
  }

  function handleFormSubmit(e: FormEvent): void {
    e.preventDefault();
    void submitQuestion(input);
  }

  return (
    <section
      aria-label="Sales Assistant"
      className="rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Sales Assistant
          </h2>
          <p className="text-xs text-slate-500">
            Live analytics across {orders.length} order(s)
          </p>
        </div>

        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((prev) => !prev)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          {isOpen ? 'Collapse' : 'Open Chat'}
        </button>
      </div>

      {isOpen && (
        <div className="border-t border-slate-100 p-5 pt-4">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {QUICK_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isLoading}
                onClick={() => void submitQuestion(q)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <div
            data-testid="assistant-messages"
            className="mb-3 max-h-72 space-y-2.5 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50/60 p-3"
          >
            {messages.length === 0 ? (
              <p className="text-xs text-slate-500">
                Ask about total revenue, best-selling options, coupon usage,
                payment methods, or daily sales (English or Bangla).
              </p>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg px-3 py-2 text-xs ${
                    msg.role === 'user'
                      ? 'ml-6 bg-indigo-600 text-white'
                      : 'mr-6 border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">
                    {msg.text}
                  </p>
                  {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <p className="mt-1 text-[10px] text-slate-400">
                      Tools: {Array.from(new Set(msg.toolsUsed)).join(', ')}
                    </p>
                  )}
                </div>
              ))
            )}
            {isLoading && (
              <div className="mr-6 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
                Checking order analytics...
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              data-testid="assistant-error"
              className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="flex gap-2">
            <input
              type="text"
              aria-label="Ask Sales Assistant"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about sales, coupons, or top items..."
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoading || input.trim().length === 0}
              className="shrink-0 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
            >
              Send
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
