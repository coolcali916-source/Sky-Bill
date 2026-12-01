import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, Trash2 } from 'lucide-react';
import { apiJson } from '../lib/api.ts';

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  text: string;
  model?: string;
  timestamp: string;
}

interface BillingChatViewProps {
  messages: ChatMessageItem[];
  onChangeMessages: React.Dispatch<React.SetStateAction<ChatMessageItem[]>>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const STARTER_PROMPTS = [
  'Summarize my ready-to-submit claims and estimated payout.',
  'Compare CPT 90837 payout under Therapy ($65/hr) vs Med Management (60% CMS).',
  'Which patients have upcoming visits that still need a Superbill?',
  'What modifiers and place-of-service details apply to TRICARE West telehealth psychotherapy?',
];

export function BillingChatView({
  messages,
  onChangeMessages,
  onNotify,
}: BillingChatViewProps) {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'standard' | 'fast'>('standard');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || isSending) return;

    setChatError(null);
    const historyPayload = messages.map((m) => ({ role: m.role, text: m.text }));
    const userMessage: ChatMessageItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    onChangeMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsSending(true);

    try {
      const res = await apiJson<{ reply: string; model: string }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          history: historyPayload,
          mode,
        }),
      });
      const assistantMessage: ChatMessageItem = {
        id: `model-${Date.now()}`,
        role: 'model',
        text: res.reply,
        model: res.model,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      onChangeMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to get a response from Billing Assistant.';
      setChatError(msg);
      onNotify(msg, 'error');
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col h-[calc(100vh-8.5rem)] min-h-[540px]">
      {/* Chat Header */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="font-display text-base font-semibold text-slate-900">
            TRICARE West & Clinical Billing Assistant
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Grounded in your live SkyBill patients, authorizations, claims, and September 2026 TRICARE Rate Sheet.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setMode('standard')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                mode === 'standard'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Standard
            </button>
            <button
              type="button"
              onClick={() => setMode('fast')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                mode === 'fast'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Fast Lookup
            </button>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onChangeMessages([]);
                setChatError(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 bg-slate-50/40">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto py-8 space-y-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-slate-800">
                <MessageSquare className="w-4 h-4 text-[#0369A1]" />
                <h2 className="font-display text-sm font-semibold">
                  Ask about claims, CPT rates, referrals, or TRICARE West coding
                </h2>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                This assistant reads your current SkyBill database summary (claims, appointments, patients, and September 2026 rate tracks) and keeps full conversation context across follow-up questions.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="text-left p-3.5 bg-white border border-slate-200 rounded-md hover:border-[#0369A1] hover:bg-slate-50/70 transition-colors text-xs text-slate-700 leading-relaxed"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-4">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 mb-1 px-1">
                    <span className="font-medium text-slate-700">
                      {isUser ? 'You' : 'SkyBill Assistant'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{msg.timestamp}</span>
                    {!isUser && msg.model && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{msg.model}</span>
                      </>
                    )}
                  </div>
                  <div
                    className={`max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-[#0369A1] text-white'
                        : 'bg-white border border-slate-200 text-slate-800'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            })}

            {isSending && (
              <div className="flex flex-col items-start">
                <div className="text-[11px] text-slate-500 mb-1 px-1">
                  <span className="font-medium text-slate-700">SkyBill Assistant</span>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-500">
                  Reviewing billing workspace and generating response...
                </div>
              </div>
            )}
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Error Bar */}
      {chatError && (
        <div className="px-6 py-2.5 bg-red-50 border-t border-red-200 text-xs text-red-700">
          {chatError}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-6 py-4 bg-white border-t border-slate-200 flex items-end gap-3 shrink-0"
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isSending}
          placeholder="Ask about a claim, CPT code, TriWest authorization, or draft a progress note... (Enter to send)"
          className="flex-1 resize-none px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:bg-white focus:border-[#0369A1]"
        />
        <button
          type="submit"
          disabled={isSending || !input.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-[#0369A1] rounded-md hover:bg-[#075985] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      </form>
    </div>
  );
}
