export type IssueLevel = "ERROR" | "WARNING" | "INFO";

export interface Issue {
  code: string;
  level: IssueLevel;
  sheet: "Creators" | "Invitations" | "File" | null;
  /** Excel row number (1-based, as shown in Excel). */
  row: number | null;
  field: string | null;
  value: string | null;
  message: string;
  fix: string;
}

export interface CreatorRow {
  creatorId: string;
  name: string;
  email: string;
  niche: string;
  standardFee: number;
  maxFee: number;
  row: number;
}

export interface InvitationRow {
  inviteId: string;
  creatorId: string;
  campaign: string;
  deliverables: string;
  /** ISO YYYY-MM-DD */
  postDeadline: string;
  managerEmail: string;
  row: number;
  sheetOrder: number;
}

export interface RosterResult {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  creators: CreatorRow[];
  invitations: InvitationRow[];
  /** Valid, distinct manager emails found in the Invitations sheet (used for rejection notices). */
  managerEmails: string[];
}

export const CREATOR_COLUMNS = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"] as const;
export const INVITATION_COLUMNS = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"] as const;

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_INVITATIONS = 500;
