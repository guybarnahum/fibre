// Role in Fibre: Deployment composition (work-market / cloudflare) for worker
// (FibreWorkMarketDurableObject). Exports the Cloudflare Worker & SQLite DO.
import { DurableObject } from "cloudflare:workers";

import {
  createWorkMarketCloudflareRouter,
  createWorkMarketCloudflareRuntime,
} from "./runtime.mjs";

export class FibreWorkMarketDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.runtime = null;
  }

  runtimeForRequest() {
    if (this.runtime === null) {
      this.runtime = createWorkMarketCloudflareRuntime({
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

export default createWorkMarketCloudflareRouter();
