// The parts of Express this server uses (the package ships no types of its own).
declare module "express" {
  import type { IncomingMessage, ServerResponse, Server } from "node:http";
  export interface Request extends IncomingMessage {
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
    ip?: string;
    path: string;
    originalUrl: string;
    protocol: string;
    header(name: string): string | undefined;
    get(name: string): string | undefined;
    accepts(types: string[]): string | false;
  }
  export interface Response extends ServerResponse {
    status(code: number): this;
    json(body: unknown): this;
    send(body: unknown): this;
    set(name: string, value: string | string[]): this;
    set(headers: Record<string, string>): this;
    type(t: string): this;
    append(name: string, value: string | string[]): this;
    redirect(status: number, url: string): void;
  }
  export type NextFunction = (e?: unknown) => void;
  export type RequestHandler = (req: Request, res: Response, next: NextFunction) => unknown;
  type Path = string | string[] | RegExp;
  export interface Router extends RequestHandler {
    use(...h: (RequestHandler | ErrorHandler)[]): this;
    use(path: Path, ...h: RequestHandler[]): this;
    all(path: Path, ...h: RequestHandler[]): this;
    get(path: Path, ...h: RequestHandler[]): this;
    post(path: Path, ...h: RequestHandler[]): this;
    put(path: Path, ...h: RequestHandler[]): this;
    delete(path: Path, ...h: RequestHandler[]): this;
  }
  export type ErrorHandler = (e: unknown, req: Request, res: Response, next: NextFunction) => unknown;
  export interface Express extends Router {
    disable(name: string): this;
    set(name: string, value: unknown): this;
    listen(port: number, host: string, cb?: () => void): Server;
    listen(port: number, cb?: () => void): Server;
  }
  interface E {
    (): Express;
    Router(): Router;
    json(o?: { limit?: string; inflate?: boolean }): RequestHandler;
    raw(o?: { limit?: string | number; type?: string | (() => boolean); inflate?: boolean }): RequestHandler;
    urlencoded(o?: { extended?: boolean; limit?: string; inflate?: boolean }): RequestHandler;
  }
  const express: E;
  export default express;
}
