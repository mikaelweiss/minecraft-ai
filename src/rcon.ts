import { Socket, connect } from "node:net";

const TYPE_COMMAND = 2;
const TYPE_AUTH = 3;

interface PendingReq {
  resolve: (body: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class RconClient {
  private sock: Socket | null = null;
  private buf = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, PendingReq>();

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly password: string,
    private readonly timeoutMs = 15000,
  ) {}

  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const sock = connect(this.port, this.host);
      this.sock = sock;
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error(`RCON connect timeout (${this.host}:${this.port})`));
      }, this.timeoutMs);

      sock.once("connect", () => {
        clearTimeout(timer);
        resolve();
      });
      sock.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      sock.on("data", (chunk) => this.onData(chunk));
      sock.on("close", () => {
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error("RCON socket closed"));
        }
        this.pending.clear();
      });
    });

    const authRes = await this.rawRequest(TYPE_AUTH, this.password);
    if (authRes.id === -1) {
      this.close();
      throw new Error("RCON authentication failed (wrong password)");
    }
  }

  private onData(chunk: Buffer): void {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 4) {
      const len = this.buf.readInt32LE(0);
      if (len < 10 || len > 1024 * 1024) {
        this.buf = Buffer.alloc(0);
        return;
      }
      if (this.buf.length < len + 4) break;
      const id = this.buf.readInt32LE(4);
      const body = this.buf.subarray(12, len + 2).toString("utf8");
      this.buf = this.buf.subarray(len + 4);
      const req = this.pending.get(id);
      if (req) {
        clearTimeout(req.timer);
        this.pending.delete(id);
        req.resolve(body);
      }
    }
  }

  private rawRequest(type: number, body: string): Promise<{ id: number; body: string }> {
    return new Promise((resolve, reject) => {
      if (!this.sock) {
        reject(new Error("RCON not connected"));
        return;
      }
      const id = this.nextId++;
      const payload = Buffer.from(body, "utf8");
      const packet = Buffer.alloc(14 + payload.length);
      packet.writeInt32LE(10 + payload.length, 0);
      packet.writeInt32LE(id, 4);
      packet.writeInt32LE(type, 8);
      payload.copy(packet, 12);
      packet.writeUInt16LE(0, 12 + payload.length);

      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RCON command timed out: ${body.slice(0, 60)}`));
      }, this.timeoutMs);

      this.pending.set(id, {
        resolve: (resBody) => resolve({ id, body: resBody }),
        reject,
        timer,
      });
      this.sock.write(packet);
    });
  }

  async send(command: string): Promise<string> {
    const clean = command.startsWith("/") ? command.slice(1) : command;
    const res = await this.rawRequest(TYPE_COMMAND, clean);
    return res.body;
  }

  async sendMany(commands: string[]): Promise<string[]> {
    const out: string[] = [];
    for (const cmd of commands) {
      const trimmed = cmd.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      if (trimmed.startsWith("sleep ")) {
        await Bun.sleep(Number(trimmed.slice(6)));
        continue;
      }
      out.push(await this.send(trimmed));
    }
    return out;
  }

  close(): void {
    if (this.sock) {
      this.sock.end();
      this.sock.destroy();
      this.sock = null;
    }
  }
}

export async function withRcon<T>(
  host: string,
  port: number,
  password: string,
  fn: (client: RconClient) => Promise<T>,
  timeoutMs = 15000,
): Promise<T> {
  const client = new RconClient(host, port, password, timeoutMs);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    client.close();
  }
}
