import { BadRequestException } from '@nestjs/common';
import { ZodError } from 'zod';

/** Runs a zod parse and turns validation errors into 400s. */
export function parse<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ZodError) throw new BadRequestException(e.issues);
    throw e;
  }
}
