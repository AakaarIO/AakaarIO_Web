'use client';

// Arix, the frontend agent: the design chat (same backend call as before).
// The same conversation is also reachable by clicking Arix on the canvas.

import React from 'react';
import { Send } from 'lucide-react';
import { ArixFox } from '../arix/ArixFox';
import { useEditorActions } from '../actions';
import { cx } from '../ui';

const SUGGESTIONS = ['Make the hero section bolder', 'Add a pricing section with three plans', 'Use a warmer colour palette', 'Tighten the spacing between cards'];

export function AIPanel() {
  // Pulled out by name: the actions object also carries scrollRef, and the
  // React Compiler lint treats property reads on an object holding a ref as
  // ref reads during render (this file had 11 such errors before).
  const { messages, input, setInput, handleSendMessage, isTyping, scrollRef } = useEditorActions();
  return (
    <div className="flex flex-col h-full">
      <div ref={scrollRef} className="flex-1 p-4 space-y-3 overflow-y-auto">
        {messages.length === 0 && (
          <div className="py-6 text-center">
            <span className="inline-flex items-center justify-center w-16 h-16 mb-3 rounded-full bg-[var(--s-active)]">
              <ArixFox size={52} />
            </span>
            <p className="text-[14px] font-semibold">Hi, I’m Arix — your frontend agent</p>
            <p className="mt-1 text-xs text-[var(--s-muted)]">Describe a change and I’ll edit the design on this page. Every change can be undone. You can also click me on the canvas.</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={cx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div
              className={cx(
                'max-w-[85%] px-3 py-2 rounded-2xl text-[13px] leading-relaxed whitespace-pre-wrap',
                m.role === 'user' ? 'bg-[var(--s-accent)] text-[var(--s-on-accent)] rounded-br-md' : 'bg-[var(--s-raised)] text-[var(--s-text)] rounded-bl-md',
              )}
            >
              {m.content}
            </div>
          </div>
        ))}
        {isTyping && (
          <div className="flex gap-1 px-3 py-3 w-14 rounded-2xl bg-[var(--s-raised)]">
            {[0, 1, 2].map((i) => (
              <span key={i} className="w-1.5 h-1.5 rounded-full bg-[var(--s-faint)] animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </div>
        )}
      </div>

      {messages.length === 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-3">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => setInput(s)} className="px-2.5 py-1 text-xs rounded-full border border-[var(--s-border)] text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]">
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="p-3 border-t border-[var(--s-border)]">
        <div className="relative">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSendMessage())}
            placeholder="Describe what to change…"
            rows={3}
            className="w-full py-2.5 pl-3 pr-11 text-[13px] rounded-xl resize-none border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)] placeholder:text-[var(--s-faint)] outline-none focus:border-[var(--s-accent)]"
          />
          <button
            type="button"
            title="Send"
            onClick={handleSendMessage}
            disabled={!input.trim()}
            className="absolute right-2 bottom-3 p-1.5 rounded-lg bg-[var(--s-accent)] text-[var(--s-on-accent)] disabled:opacity-40"
          >
            <Send size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
