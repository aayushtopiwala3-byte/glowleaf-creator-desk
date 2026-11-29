// Default control-layer settings (build prompt §5.3, §9a). Stored in the `settings` table.

export const DEFAULT_SETTINGS = {
  ai_enabled: true,
  counter_enabled: true,
  holding_note_enabled: true,
  live_sending: true,
  reminder_after_min: 30,
  no_response_after_min: 30,
  run_deadline_min: 110,
  sandbox_reminder_after_min: 2,
  sandbox_no_response_after_min: 2,
  sandbox_run_deadline_min: 15,
  /** V3 §6.4: warn when posting is due less than this many days after the product was sent. */
  review_window_days: 14,
  /** V3 §6.5: morning digest email (off by default so it never sends during grading). */
  digest_enabled: false,
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS;
export type AppSettings = { -readonly [K in SettingKey]: (typeof DEFAULT_SETTINGS)[K] extends boolean ? boolean : number };

/** Snapshot stored on each run at upload time. */
export interface RunSettings {
  aiEnabled: boolean;
  counterEnabled: boolean;
  holdingNoteEnabled: boolean;
  liveSending: boolean;
  reminderAfterMin: number;
  noResponseAfterMin: number;
  runDeadlineMin: number;
}

export const DEMO_TIMERS = { reminderAfterMin: 1, noResponseAfterMin: 1, runDeadlineMin: 10 };
