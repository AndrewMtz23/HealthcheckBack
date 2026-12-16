export type DeliveryState = 'pending' | 'sending' | 'sent' | 'retry' | 'failed' | 'cancelled' | 'uncertain';
export type Frequency = 'diaria' | 'semanal' | 'inmediata';
export interface DeliveryWindow { from: Date; until: Date }
export interface RetryOutcome {
  state: 'retry' | 'failed' | 'uncertain';
  delay: number;
  code: 'SMTP_TEMPORARY' | 'SMTP_REJECTED' | 'SMTP_OUTCOME_UNKNOWN';
}
