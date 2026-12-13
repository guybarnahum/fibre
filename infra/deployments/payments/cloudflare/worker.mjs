// Role in Fibre: Deployment composition (payments / cloudflare) for worker
// (FibrePaymentsDurableObject). Exports the Cloudflare Worker & SQLite DO.
import { DurableObject } from "cloudflare:workers";

import {
  createPaymentsCloudflareRouter,
  createPaymentsCloudflareRuntime,
} from "./runtime.mjs";

export class FibrePaymentsDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.runtime = null;
  }

  runtimeForRequest() {
    if (this.runtime === null) {
      this.runtime = createPaymentsCloudflareRuntime({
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

export default createPaymentsCloudflareRouter();
