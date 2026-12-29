const DELIVERY_PREFIX = "delivery:";
const AUDIT_PREFIX = "audit:";

export class ExternalFormDeliveryDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    if (request.method !== "POST") return Response.json({ ok: false, error: "Method not allowed." }, { status: 405 });
    let input;
    try { input = await request.json(); } catch { return Response.json({ ok: false, error: "Invalid request." }, { status: 400 }); }
    try {
      const result = await this.state.storage.transaction(async tx => {
        const op = String(input.op || "");
        const id = String(input.id || "");
        if (op === "create") {
          if (!id || await tx.get(DELIVERY_PREFIX + id)) throw Object.assign(new Error("Delivery already exists."), { status: 409 });
          const record = input.record;
          if (!record || record.id !== id) throw Object.assign(new Error("Invalid delivery record."), { status: 400 });
          await tx.put(DELIVERY_PREFIX + id, record);
          for (const event of record.auditEvents || []) await tx.put(AUDIT_PREFIX + id + ":" + event.sequence, event);
          return { record };
        }
        if (op === "get") {
          const record = await tx.get(DELIVERY_PREFIX + id);
          return { record: record || null };
        }
        if (op === "list") {
          const values = await tx.list({ prefix: DELIVERY_PREFIX });
          const records = [...values.values()].filter(item => !input.ownerUid || item.initiatorUid === input.ownerUid);
          return { records };
        }
        if (op === "update") {
          const current = await tx.get(DELIVERY_PREFIX + id);
          if (!current) throw Object.assign(new Error("Delivery not found."), { status: 404 });
          if (input.expectedVersion !== current.version) throw Object.assign(new Error("Delivery changed; reload and retry."), { status: 409 });
          const next = input.record;
          if (!next || next.id !== id || next.version !== current.version + 1) throw Object.assign(new Error("Invalid delivery update."), { status: 400 });
          const priorEvents = current.auditEvents || [];
          const nextEvents = next.auditEvents || [];
          const appendedEvents = nextEvents.slice(priorEvents.length);
          let previousHash = priorEvents.at(-1)?.hash || "GENESIS";
          const validAppend = appendedEvents.length >= 1 && appendedEvents.length <= 2 &&
            appendedEvents.every((event, index) => {
              const valid = event?.sequence === priorEvents.length + index + 1 && event?.previousHash === previousHash && typeof event.hash === "string" && /^[a-f0-9]{64}$/.test(event.hash);
              previousHash = event?.hash || "";
              return valid;
            });
          if (!validAppend || JSON.stringify(nextEvents.slice(0, priorEvents.length)) !== JSON.stringify(priorEvents)) {
            throw Object.assign(new Error("Audit history must be append-only and hash-linked."), { status: 409 });
          }
          await tx.put(DELIVERY_PREFIX + id, next);
          for (const event of next.auditEvents || []) {
            if (event.sequence > (current.auditEvents || []).length) await tx.put(AUDIT_PREFIX + id + ":" + event.sequence, event);
          }
          return { record: next };
        }
        if (op === "active") {
          const values = await tx.list({ prefix: DELIVERY_PREFIX });
          const records = [...values.values()].filter(item => ["Sent", "Opened"].includes(item.status));
          return { records };
        }
        if (op === "audit") {
          const values = await tx.list({ prefix: AUDIT_PREFIX + id + ":" });
          return { events: [...values.values()].sort((a, b) => a.sequence - b.sequence) };
        }
        throw Object.assign(new Error("Unsupported storage operation."), { status: 400 });
      });
      return Response.json({ ok: true, ...result });
    } catch (error) {
      return Response.json({ ok: false, error: String(error?.message || "Storage operation failed."), code: Number(error?.status) === 409 ? "CONFLICT" : "STORAGE_ERROR" }, { status: Number(error?.status) || 500 });
    }
  }
}
