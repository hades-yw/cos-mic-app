import { Inject, Injectable } from '@nestjs/common';
import { DB, type Db } from '../../db/db.module.js';
import { redeemables } from '../../db/schema.js';
import { signedCode } from './signing.js';

/** Works with the main connection or inside a transaction. */
type Executor = Pick<Db, 'insert'>;

export interface IssueRedeemableInput {
  eventId: string;
  /** The module issuing the code, so scans can be routed back to it. */
  issuerModule: string;
  kind: string;
  /** Shown to staff when the code is scanned. */
  payload: { name: string; qty?: number } & Record<string, unknown>;
  orderId?: string;
}

/**
 * Platform API for modules: "issue a Redeemable". Modules never write to the
 * redeemables table themselves, so every code is scanned through one path.
 */
@Injectable()
export class RedeemablesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async issue(input: IssueRedeemableInput, executor: Executor = this.db) {
    const [row] = await executor
      .insert(redeemables)
      .values({
        eventId: input.eventId,
        orderId: input.orderId,
        issuerModule: input.issuerModule,
        kind: input.kind,
        payload: input.payload,
        qrValue: signedCode(input.eventId, input.kind),
      })
      .returning();
    return row;
  }
}
