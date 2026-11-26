import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { CloseIcon } from './Icons';
import {
  askSalesAssistant,
  type ChatTurnMessage,
  type SalesAssistantResult,
} from '../assistant/geminiService';
import type { MenuFixture, StoredOrder } from '../types/domain';

interface UiChatMessage extends ChatTurnMessage {
  id: string;
}

interface SalesAssistantProps {
  orders: StoredOrder[];
  menu: MenuFixture;
  defaultOpen?: boolean;
  isOpen?: boolean;
  onToggleOpen?: (open: boolean) => void;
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
  defaultOpen = false,
  isOpen: controlledOpen,
  onToggleOpen,
  askFn = askSalesAssistant,
}: SalesAssistantProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      setInternalOpen(next);
      onToggleOpen?.(next);
    },
    [onToggleOpen],
  );

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    inputRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, setOpen]);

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
    <>
      {!isOpen && (
        <button
          type="button"
          aria-label="Open Sales Assistant"
          aria-expanded={false}
          onClick={() => setOpen(true)}
          className="fixed right-5 bottom-5 z-40 flex items-center gap-2 rounded-xl bg-[#14452f] px-4 py-2.5 text-xs font-semibold text-white shadow-lg transition hover:bg-[#0e3423]"
        >
          <span aria-hidden="true">✨</span>
          <span>Sales Assistant</span>
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold text-[#f3ead8]">
            {orders.length}
          </span>
        </button>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#171a16]/25 backdrop-blur-[1px]">
          <section
            aria-label="Sales Assistant"
            className="flex h-full w-full max-w-md flex-col border-l border-[#e5e0d4] bg-[#fbf9f3] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#e5e0d4] bg-white px-5 py-4">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#14452f] text-sm text-white"
                >
                  ✨
                </span>
                <div>
                  <h2 className="text-sm font-bold text-[#171a16]">
                    Sales Assistant
                  </h2>
                  <p className="text-[11px] text-[#6b6e66]">
                    Live analytics across {orders.length} order(s)
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-expanded={true}
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e0d4] bg-white px-3 py-1.5 text-xs font-semibold text-[#171a16] hover:bg-[#f6f3eb]"
              >
                <CloseIcon />
                <span>Close</span>
              </button>
            </div>

            <div className="border-b border-[#efeae0] bg-white/70 px-5 py-3">
              <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#6b6e66]">
                Quick Questions
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void submitQuestion(q)}
                    className="rounded-full border border-[#e5e0d4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#171a16] hover:border-[#14452f] hover:bg-[#e6f0eb] hover:text-[#14452f] disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div
              data-testid="assistant-messages"
              aria-live="polite"
              className="flex-1 space-y-3 overflow-y-auto p-5"
            >
              {messages.length === 0 ? (
                <div className="rounded-xl border border-[#e5e0d4] bg-white p-4 text-xs leading-relaxed text-[#6b6e66]">
                  Ask in plain English (or Bangla) about order counts, total
                  revenue, best-selling options, payment method breakdown,
                  average order value, coupons, or a specific date.
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-2xl px-3.5 py-2.5 text-xs ${
                      msg.role === 'user'
                        ? 'ml-8 bg-[#14452f] text-white'
                        : 'mr-8 border border-[#e5e0d4] bg-white text-[#171a16]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {msg.text}
                    </p>
                  </div>
                ))
              )}
              {isLoading && (
                <div className="mr-8 rounded-2xl border border-[#e5e0d4] bg-white px-3.5 py-2.5 text-xs text-[#6b6e66]">
                  Checking order analytics...
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                data-testid="assistant-error"
                className="mx-5 mb-2 rounded-xl border border-rose-200 bg-[#fdecec] px-3 py-2 text-xs text-[#b42318]"
              >
                {error}
              </div>
            )}

            <form
              onSubmit={handleFormSubmit}
              className="flex gap-2 border-t border-[#e5e0d4] bg-white p-4"
            >
              <input
                ref={inputRef}
                type="text"
                aria-label="Ask Sales Assistant"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask a sales question..."
                className="w-full rounded-xl border border-[#e5e0d4] bg-[#faf8f3] px-3 py-2 text-sm text-[#171a16] focus:border-[#14452f] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={isLoading || input.trim().length === 0}
                aria-busy={isLoading}
                className="shrink-0 rounded-xl bg-[#14452f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0e3423] disabled:cursor-not-allowed disabled:bg-[#dfd8c8] disabled:text-[#7c786e]"
              >
                Send
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
