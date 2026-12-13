// Role in Fibre: Deployment composition (banking / cloudflare) for worker
// (FibreBankingDurableObject). Exports the Cloudflare Worker & SQLite DO.
import { DurableObject } from "cloudflare:workers";

import {
  createBankingCloudflareRouter,
  createBankingCloudflareRuntime,
} from "./runtime.mjs";

export class FibreBankingDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.runtime = null;
  }

  runtimeForRequest() {
    if (this.runtime === null) {
      this.runtime = createBankingCloudflareRuntime({
        storage: this.ctx.storage,
        env: this.env,
      });
    }
    return this.runtime;
  }

  async fetch(request) {
    return this.runtimeForRequest().fetch(request);
  }
}

export default createBankingCloudflareRouter();
