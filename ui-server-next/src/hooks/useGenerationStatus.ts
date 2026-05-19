"use client";

/**
 * useGenerationStatus — Server-Sent Events hook.
 * Connects to /api/v1/app/design/status/{taskId} and streams live state updates.
 *
 * Usage:
 *   const { state, message, isDone } = useGenerationStatus(taskId);
 */
import { useEffect, useRef, useState } from "react";
import { projectsApi } from "@/services/apiClient";

export type GenerationState =
  | "PENDING"
  | "PROCESSING"
  | "SUBMITTED"
  | "REVIEWING"
  | "APPROVED"
  | "FAILED"
  | "ESCALATED";

const TERMINAL_STATES: GenerationState[] = ["APPROVED", "FAILED", "ESCALATED"];

interface UseGenerationStatusReturn {
  state: GenerationState;
  message: string;
  isDone: boolean;
  error: string | null;
}

export function useGenerationStatus(taskId: string | null): UseGenerationStatusReturn {
  const [state, setState] = useState<GenerationState>("PENDING");
  const [message, setMessage] = useState("Queued…");
  const [error, setError] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!taskId) return;

    const url = projectsApi.statusUrl(taskId);
    const es = new EventSource(url, { withCredentials: true });
    esRef.current = es;

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as {
          state: GenerationState;
          message?: string;
          done?: boolean;
        };
        setState(data.state);
        setMessage(data.message ?? "");

        if (data.done || TERMINAL_STATES.includes(data.state)) {
          es.close();
        }
      } catch {
        // ignore parse errors
      }
    };

    es.onerror = () => {
      setError("Lost connection to server. Refresh to retry.");
      es.close();
    };

    return () => {
      es.close();
      esRef.current = null;
    };
  }, [taskId]);

  return {
    state,
    message,
    isDone: TERMINAL_STATES.includes(state),
    error,
  };
}
