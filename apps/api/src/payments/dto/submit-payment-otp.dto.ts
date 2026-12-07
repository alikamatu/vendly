import { IsNotEmpty, IsString, Length, Matches } from 'class-validator';

export class SubmitPaymentOtpDto {
  @IsString()
  @IsNotEmpty()
  @Length(4, 12, { message: 'Enter the verification code from your phone.' })
  @Matches(/^[A-Za-z0-9-]+$/, {
    message: 'Verification code contains invalid characters.',
  })
  otp: string;
}
