// Role in Fibre: Internal read-only HTTP API for operator inspection of a
// Thread private Journal book.
import { assertId } from "./persistence-common.mjs";
import { constantTimeEqual } from "./http-common.mjs";

const ROUTE = /^\/internal\/threads\/([^/]+)\/journal$/u;

export function createThreadJournalReadApi({ journalBook, privateToken }) {
  if (journalBook === null || typeof journalBook !== "object" || typeof journalBook.read !== "function") {
    throw new TypeError("journal read API requires journalBook.read");
  }
  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      const match = ROUTE.exec(url.pathname);
      if (match === null) return null;
      if (request.method !== "GET") return Response.json({ error:"method_not_allowed" }, { status:405 });
      if (!constantTimeEqual(request.headers.get("x-fibre-private-token"), privateToken)) {
        return Response.json({ error:"private_token_required" }, { status:403 });
      }
      const threadId = decodeURIComponent(match[1]);
      assertId("journal threadId", threadId);
      const book = await journalBook.read(threadId);
      if (book === null) return Response.json({ journal:null }, { headers:{ "cache-control":"no-store" } });
      return Response.json({
        journal:{
          objectKey:journalBook.key(threadId),
          profile:book.profile,
          document:book.document,
        },
      }, { headers:{ "cache-control":"no-store" } });
    },
  });
}
