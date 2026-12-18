export type DeliveryState = 'pending' | 'sending' | 'sent' | 'retry' | 'failed' | 'cancelled' | 'uncertain';
export type Frequency = 'diaria' | 'semanal' | 'inmediata';
export interface DeliveryWindow { from: Date; until: Date }
export interface RetryOutcome {
  state: 'retry' | 'failed' | 'uncertain';
  delay: number;
  code: 'SMTP_TEMPORARY' | 'SMTP_REJECTED' | 'SMTP_OUTCOME_UNKNOWN';
}

export interface Recipient { id?: number; email: string; nombre?: string | null }
export interface Announcement { title: string; body: string }
export interface Content { titulo: string; mensaje: string }
export interface Notice extends Content {
  id: number;
  noticia_id?: number | null;
  noticia_titulo?: string | null;
  tema?: string | null;
  tema_nombre?: string | null;
  confianza?: number | string | null;
}
export type BulkNotice = Notice & Recipient;
export type Send<T> = (user: Recipient, payload: T, messageId: string) => Promise<unknown>;
export type Outcome = RetryOutcome | {state: 'sent'; delay: 0; code: null};
export interface RunStatus { ready: boolean; busy?: boolean }
