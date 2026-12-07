export interface SmsDispatchRequest {
  toE164: string;
  body: string;
  correlationId?: string;
  senderOverride?: string;
}

export interface SmsAdapterResult {
  sent: boolean;
  provider: string;
  providerMessageId?: string;
  errorCode?: string;
  retryable?: boolean;
}

export interface SmsProviderAdapter {
  readonly name: string;
  isConfigured(): boolean;
  send(request: SmsDispatchRequest): Promise<SmsAdapterResult>;
}
