import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import {
  PaystackChargeService,
  buildGuestPlaceholderEmail,
  isGuestPlaceholderEmail,
} from './paystack-charge.service';

describe('PaystackChargeService (T2.1)', () => {
  let postMock: jest.Mock;
  let service: PaystackChargeService;

  beforeEach(() => {
    postMock = jest.fn();
    service = new PaystackChargeService({
      post: postMock,
    } as unknown as HttpService);
  });

  it('sends pesewas, GHS currency, local 10-digit phone, network provider, and placeholder email when omitted', async () => {
    postMock.mockReturnValue(
      of({
        data: {
          status: true,
          data: {
            id: 987654,
            reference: 'PAY_REF_1',
            status: 'pay_offline',
            display_text: 'Please complete authorization on your phone',
          },
        },
      }),
    );

    const res = await service.chargeMobileMoney({
      correlationId: 'pay_1',
      amountGhs: 125.5,
      reference: 'PAY_REF_1',
      walletPhone: '+233241234567',
      network: 'mtn',
    });

    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock).toHaveBeenCalledWith(
      '/charge',
      expect.objectContaining({
        amount: 12550,
        currency: 'GHS',
        reference: 'PAY_REF_1',
        email: '233241234567@guest.verndly.com',
        mobile_money: {
          phone: '0241234567',
          provider: 'mtn',
        },
      }),
      expect.objectContaining({ timeout: 20_000 }),
    );
    expect(res).toEqual({
      ok: true,
      nextState: 'awaiting_approval',
      providerStatus: 'pay_offline',
      providerRef: '987654',
      displayText: 'Please complete authorization on your phone',
    });
  });

  it('uses buyer email when provided and identifies placeholder emails', async () => {
    postMock.mockReturnValue(
      of({
        data: {
          status: true,
          data: {
            id: 222,
            reference: 'PAY_REF_2',
            status: 'send_otp',
            display_text: 'Enter Telecel voucher',
          },
        },
      }),
    );

    const res = await service.chargeMobileMoney({
      correlationId: 'pay_2',
      amountGhs: 50,
      reference: 'PAY_REF_2',
      walletPhone: '0201234567',
      network: 'vod',
      email: 'ama@example.com',
    });

    expect(postMock).toHaveBeenCalledWith(
      '/charge',
      expect.objectContaining({
        email: 'ama@example.com',
        mobile_money: { phone: '0201234567', provider: 'vod' },
      }),
      expect.any(Object),
    );
    expect(res).toEqual({
      ok: true,
      nextState: 'awaiting_otp',
      providerStatus: 'send_otp',
      providerRef: '222',
      displayText: 'Enter Telecel voucher',
    });

    expect(
      isGuestPlaceholderEmail(buildGuestPlaceholderEmail('+233241234567')),
    ).toBe(true);
    expect(isGuestPlaceholderEmail('ama@example.com')).toBe(false);
  });

  it('never marks paid directly when /charge returns immediate success', async () => {
    postMock.mockReturnValue(
      of({
        data: {
          status: true,
          data: {
            id: 333,
            reference: 'PAY_REF_3',
            status: 'success',
          },
        },
      }),
    );

    const res = await service.chargeMobileMoney({
      correlationId: 'pay_3',
      amountGhs: 80,
      reference: 'PAY_REF_3',
      walletPhone: '0261234567',
      network: 'atl',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.nextState).toBe('awaiting_approval');
      expect(res.shouldVerifyImmediately).toBe(true);
    }
  });

  it('maps failed charge responses to safe error codes without raw provider text', async () => {
    postMock.mockReturnValue(
      of({
        data: {
          status: false,
          message: 'Charge attempted',
          data: {
            status: 'failed',
            gateway_response: 'Subscriber has insufficient balance on wallet',
          },
        },
      }),
    );

    const res = await service.chargeMobileMoney({
      correlationId: 'pay_4',
      amountGhs: 100,
      reference: 'PAY_REF_4',
      walletPhone: '0241234567',
      network: 'mtn',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.nextState).toBe('failed');
      expect(res.error.code).toBe('INSUFFICIENT_BALANCE');
      expect(res.error.message).not.toContain('Subscriber has');
    }
  });

  it('returns retryable timeout error without creating a second charge on provider timeout', async () => {
    postMock.mockReturnValue(
      throwError(() => ({
        code: 'ECONNABORTED',
        message: 'timeout of 20000ms exceeded',
      })),
    );

    const res = await service.chargeMobileMoney({
      correlationId: 'pay_5',
      amountGhs: 40,
      reference: 'PAY_REF_5',
      walletPhone: '0541234567',
      network: 'mtn',
    });

    expect(postMock).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.retryable).toBe(true);
      expect(res.nextState).toBeNull();
      expect(res.error.code).toBe('PROVIDER_TIMEOUT');
    }
  });

  it('submitOtp maps valid OTP to awaiting_approval and invalid OTP to retryable INVALID_OTP', async () => {
    postMock.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            status: 'pay_offline',
            display_text: 'Approve on your phone',
          },
        },
      }),
    );

    const okRes = await service.submitOtp({
      correlationId: 'pay_6',
      reference: 'PAY_REF_6',
      otp: '123456',
      network: 'vod',
    });
    expect(okRes).toEqual({
      ok: true,
      nextState: 'awaiting_approval',
      providerStatus: 'pay_offline',
      displayText: 'Approve on your phone',
    });

    postMock.mockReturnValueOnce(
      of({
        data: {
          status: false,
          message: 'Invalid OTP supplied',
        },
      }),
    );

    const failRes = await service.submitOtp({
      correlationId: 'pay_6',
      reference: 'PAY_REF_6',
      otp: '000000',
      network: 'vod',
    });
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) {
      expect(failRes.retryable).toBe(true);
      expect(failRes.error.code).toBe('INVALID_OTP');
    }
  });
});
