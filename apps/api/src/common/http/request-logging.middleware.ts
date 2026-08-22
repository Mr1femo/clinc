import { Injectable, Logger, NestMiddleware } from "@nestjs/common";
import { NextFunction, Response } from "express";
import { RequestWithId } from "./request-id.middleware";

/**
 * Structured request logging — method/path/status/duration/requestId only.
 * Never logs bodies, tokens, passwords, or PHI-bearing query strings.
 */
@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  private readonly logger = new Logger("HTTP");

  use(req: RequestWithId, res: Response, next: NextFunction) {
    const started = Date.now();
    const path = (req.originalUrl || req.url || "").split("?")[0];
    res.on("finish", () => {
      this.logger.log({
        msg: "request",
        requestId: req.requestId,
        method: req.method,
        path,
        statusCode: res.statusCode,
        durationMs: Date.now() - started,
      });
    });
    next();
  }
}
