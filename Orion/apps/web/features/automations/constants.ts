import type { AutomationSettings } from "./types";

export const defaultAutomationSettings: AutomationSettings = {
  retryPolicy: "5-minutes",
  maxRetries: 3,
  notifyOnFailure: true,
  notifyOnPause: true,
  executionPolicy: "finish-running",
  timeoutMs: 30000,
  concurrencyLimit: 5,
  failureThreshold: 3,
  auditRetentionDays: 90,
  notifyOnSuccess: false,
  notifyOnRecovery: true,
  manualApproval: false,
};
