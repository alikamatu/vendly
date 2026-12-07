import { PrismaService } from '../prisma/prisma.service';
import { SmsGatewayService } from './sms-gateway.service';
import { SmsProviderAdapter } from './sms-provider.interface';

describe('SmsGatewayService (T4.1)', () => {
  let logCreateMock: jest.Mock;
  let prismaMock: { smsDeliveryLog: { create: jest.Mock } };

  beforeEach(() => {
    logCreateMock = jest.fn().mockResolvedValue({ id: 'log-1' });
    prismaMock = { smsDeliveryLog: { create: logCreateMock } };
  });

  it('retries transient errors on primary provider with backoff and logs masked phone', async () => {
    const primary: SmsProviderAdapter = {
      name: 'arkesel',
      isConfigured: () => true,
      send: jest
        .fn()
        .mockResolvedValueOnce({
          sent: false,
          provider: 'arkesel',
          errorCode: 'PROVIDER_TRANSIENT_ERROR',
          retryable: true,
        })
        .mockResolvedValueOnce({
          sent: true,
          provider: 'arkesel',
          providerMessageId: 'ark-msg-1',
        }),
    };
    const fallbackSend = jest.fn();
    const fallback: SmsProviderAdapter = {
      name: 'hubtel',
      isConfigured: () => true,
      send: fallbackSend,
    };

    const gateway = new SmsGatewayService(
      primary,
      fallback,
      prismaMock as unknown as PrismaService,
      { maxAttempts: 3, baseDelayMs: 0 },
    );

    const res = await gateway.send({
      toE164: '+233241234567',
      body: 'Test message',
      correlationId: 'order-123',
    });

    expect(res).toEqual({
      sent: true,
      provider: 'arkesel',
      providerMessageId: 'ark-msg-1',
      attempts: 2,
      usedFallback: false,
    });
    expect(fallbackSend).not.toHaveBeenCalled();
    expect(logCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        provider: 'arkesel',
        recipient_masked: '024****567',
        correlation_id: 'order-123',
        status: 'SENT',
        attempts: 2,
      }),
    });
  });

  it('automatically fails over to fallback provider when primary exhausts retries or is unconfigured', async () => {
    const primary: SmsProviderAdapter = {
      name: 'arkesel',
      isConfigured: () => true,
      send: jest.fn().mockResolvedValue({
        sent: false,
        provider: 'arkesel',
        errorCode: 'PROVIDER_REJECTED',
        retryable: false,
      }),
    };
    const fallback: SmsProviderAdapter = {
      name: 'hubtel',
      isConfigured: () => true,
      send: jest.fn().mockResolvedValue({
        sent: true,
        provider: 'hubtel',
        providerMessageId: 'hub-msg-99',
      }),
    };

    const gateway = new SmsGatewayService(
      primary,
      fallback,
      prismaMock as unknown as PrismaService,
      { maxAttempts: 2, baseDelayMs: 0 },
    );

    const res = await gateway.send({
      toE164: '+233501234567',
      body: 'Fallback message',
      correlationId: 'pay-99',
    });

    expect(res).toEqual({
      sent: true,
      provider: 'hubtel',
      providerMessageId: 'hub-msg-99',
      attempts: 2,
      usedFallback: true,
    });
    expect(logCreateMock).toHaveBeenCalledTimes(2);
  });

  it('swapping provider requires only passing a different adapter implementation', async () => {
    const customAdapter: SmsProviderAdapter = {
      name: 'mnotify',
      isConfigured: () => true,
      send: jest.fn().mockResolvedValue({
        sent: true,
        provider: 'mnotify',
        providerMessageId: 'mn-1',
      }),
    };

    const gateway = new SmsGatewayService(
      customAdapter,
      null,
      prismaMock as unknown as PrismaService,
      { maxAttempts: 1, baseDelayMs: 0 },
    );

    const res = await gateway.send({
      toE164: '+233261234567',
      body: 'Custom provider',
    });

    expect(res.sent).toBe(true);
    expect(res.provider).toBe('mnotify');
  });
});
