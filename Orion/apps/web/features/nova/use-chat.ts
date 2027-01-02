"use client";

import { useCallback, useRef, useState } from "react";

import { friendlyError } from "@/shared/lib/friendly-error";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";
import { ask, loadChat, OPEN_CHAT, useNovaMutations, type NovaMessage } from "./api";

/**
 * One conversation with Nova, for a small surface such as the floating
 * assistant: ask, hear the answer as it is written, and carry on in the same
 * conversation the full page shows (both keep the open one in OPEN_CHAT).
 */
export function useNovaChat(page?: string) {
  const { refresh } = useNovaMutations();
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<NovaMessage[]>([]);
  const [doing, setDoing] = useState<string | null>(null); // null: not answering
  const [problem, setProblem] = useState<{ text: string; question: string } | null>(null);
  const control = useRef<AbortController | null>(null);
  const chat = useRef<string | null>(null);
  const turn = useRef(0);

  const send = useCallback(async (question: string) => {
    const text = question.trim();
    if (!text || control.current) return;
    const abort = new AbortController();
    control.current = abort;
    const mine = `new-${Date.now()}`;
    setProblem(null);
    setDoing("Thinking");
    setMessages((all) => [...all, { id: `${mine}-q`, role: "user", text }, { id: mine, role: "nova", text: "" }]);
    const change = (next: (m: NovaMessage) => NovaMessage) => setMessages((all) => all.map((m) => (m.id === mine ? next(m) : m)));
    const fail = (message: string) => {
      setProblem({ text: message, question: text });
      setMessages((all) => all.filter((m) => m.id !== mine || m.text)); // keep what was already written
    };
    try {
      await ask({ text, ...(chat.current ? { chat_id: chat.current } : {}), ...(page ? { page } : {}) }, (event) => {
        if (abort.signal.aborted) return;
        if (event.chat_id) { chat.current = event.chat_id; setChatId(event.chat_id); writeScoped(OPEN_CHAT, event.chat_id); }
        if (event.doing?.length) setDoing(event.doing.join(", "));
        if (event.clear) { setDoing("Thinking"); change((m) => ({ ...m, text: "" })); }
        if (event.text) { setDoing("Writing"); change((m) => ({ ...m, text: m.text + event.text })); }
        if (event.done) change((m) => ({ ...m, text: event.clean ?? m.text, id: event.id ?? m.id, sources: event.sources, drafts: event.drafts, plan: event.plan, asked: event.asked, choices: event.choices }));
        if (event.error) fail(event.error);
      }, abort.signal);
    } catch (found) {
      fail(friendlyError(found));
    }
    if (control.current === abort) { control.current = null; setDoing(null); }
    void refresh();
  }, [page, refresh]);

  const stop = useCallback(() => {
    turn.current += 1;
    control.current?.abort();
    control.current = null;
    setDoing(null);
    setMessages((all) => all.filter((m) => m.role === "user" || m.text));
  }, []);

  /** Start over: a new conversation. */
  const fresh = useCallback(() => {
    stop();
    chat.current = null;
    setChatId(null);
    writeScoped(OPEN_CHAT, null);
    setMessages([]);
    setProblem(null);
  }, [stop]);

  /** Pick up the conversation that was open, here or on Nova's own page. */
  const restore = useCallback(async () => {
    const saved = readScoped<string | null>(OPEN_CHAT, null);
    if (!saved || saved === chat.current || control.current) return;
    const mine = (turn.current += 1);
    try {
      const found = await loadChat(saved);
      if (mine !== turn.current) return;
      chat.current = found.id;
      setChatId(found.id);
      setMessages(found.messages);
    } catch {
      if (mine === turn.current) writeScoped(OPEN_CHAT, null); // it was deleted: start fresh, without a fuss
    }
  }, []);

  return { chatId, messages, doing, problem, busy: doing !== null, send, stop, fresh, restore };
}
