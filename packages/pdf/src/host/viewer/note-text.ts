import type { HostMessage } from "../../shared/messages";
import type {
  NoteTextAnswer,
  NoteTextRequest,
} from "../../shared/note-text-messages";

/** A viewer that does not answer in this time has nothing to copy. */
const ANSWER_TIMEOUT_MS = 10_000;

export type NoteTextQuery = Omit<NoteTextRequest, "type" | "requestId">;

/** The panel's requests for a note's text, each answered once. */
export class NoteTextRequests {
  private sequence = 0;
  private readonly pending = new Map<number, (text?: string) => void>();

  constructor(private readonly post: (message: HostMessage) => void) {}

  request(query: NoteTextQuery): Promise<string | undefined> {
    const requestId = ++this.sequence;
    return new Promise((resolve) => {
      const finish = (text?: string): void => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve(text);
      };
      const timer = setTimeout(finish, ANSWER_TIMEOUT_MS);
      this.pending.set(requestId, finish);
      this.post({ type: "noteText", requestId, ...query });
    });
  }

  answer({ requestId, text }: NoteTextAnswer): void {
    this.pending.get(requestId)?.(text);
  }

  cancelAll(): void {
    for (const finish of [...this.pending.values()]) {
      finish();
    }
  }
}
