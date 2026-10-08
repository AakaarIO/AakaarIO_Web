'use client';

// Magic AI: the design chat (same backend call as before), themed.

import React from 'react';
import { Send, Sparkles } from 'lucide-react';
import { useEditorActions } from '../actions';
import { cx } from '../ui';

const SUGGESTIONS = ['Make the hero section bolder', 'Add a pricing section with three plans', 'Use a warmer colour palette', 'Tighten the spacing between cards'];

export function AIPanel() {
  const a = useEditorActions();
  return (
    <div className="flex flex-col h-full">
      <div ref={a.scrollRef} className="flex-1 p-4 space-y-3 overflow-y-auto">
        {a.messages.length === 0 && (
          <div className="py-6 text-center">
            <span className="inline-flex items-center justify-center w-12 h-12 mb-3 rounded-full bg-[var(--s-active)] text-[var(--s-accent)]">
              <Sparkles size={22} />
            </span>
            <p className="text-[14px] font-semibold">Describe a change</p>
            <p className="mt-1 text-xs text-[var(--s-muted)]">Magic AI edits the design on this page. Every change can be undone.</p>
          </div>
        )}
        {a.messages.map((m, i) => (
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
        {a.isTyping && (
          <div className="flex gap-1 px-3 py-3 w-14 rounded-2xl bg-[var(--s-raised)]">
            {[0, 1, 2].map((i) => (
              <span key={i} className="w-1.5 h-1.5 rounded-full bg-[var(--s-faint)] animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </div>
        )}
      </div>

      {a.messages.length === 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-3">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => a.setInput(s)} className="px-2.5 py-1 text-xs rounded-full border border-[var(--s-border)] text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]">
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="p-3 border-t border-[var(--s-border)]">
        <div className="relative">
          <textarea
            value={a.input}
            onChange={(e) => a.setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), a.handleSendMessage())}
            placeholder="Describe what to change…"
            rows={3}
            className="w-full py-2.5 pl-3 pr-11 text-[13px] rounded-xl resize-none border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)] placeholder:text-[var(--s-faint)] outline-none focus:border-[var(--s-accent)]"
          />
          <button
            type="button"
            title="Send"
            onClick={a.handleSendMessage}
            disabled={!a.input.trim()}
            className="absolute right-2 bottom-3 p-1.5 rounded-lg bg-[var(--s-accent)] text-[var(--s-on-accent)] disabled:opacity-40"
          >
            <Send size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
