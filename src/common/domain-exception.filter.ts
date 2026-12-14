import { ArgumentsHost, Catch, ConflictException, ExceptionFilter, UnprocessableEntityException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { InvalidClaimTransitionError } from '../claims/claim-state-machine';
import { AllocationError } from '../payments/allocation';

/** Maps domain errors (which know nothing about HTTP) to status codes. */
@Catch(InvalidClaimTransitionError, AllocationError)
export class DomainExceptionFilter extends BaseExceptionFilter implements ExceptionFilter {
  override catch(error: InvalidClaimTransitionError | AllocationError, host: ArgumentsHost) {
    const httpError =
      error instanceof InvalidClaimTransitionError
        ? new ConflictException(error.message)
        : new UnprocessableEntityException(error.message);
    super.catch(httpError, host);
  }
}
