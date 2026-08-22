import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { Response } from "express";
import { REQUEST_ID_HEADER, RequestWithId } from "./request-id.middleware";

/**
 * Consistent API errors without stack traces, SQL, or secrets.
 * Preserves Nest HttpException response bodies (including structured codes);
 * adds requestId. Unknown errors become a generic 500.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("HTTP");

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithId>();
    const requestId =
      req.requestId ?? (res.getHeader(REQUEST_ID_HEADER) as string | undefined) ?? undefined;
    const path = (req.originalUrl || req.url || "").split("?")[0];

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = {
      statusCode: status,
      message: "Internal server error",
      error: "Internal Server Error",
    };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const raw = exception.getResponse();
      if (typeof raw === "string") {
        body = {
          statusCode: status,
          message: raw,
          error: HttpStatus[status] ?? "Error",
        };
      } else if (raw && typeof raw === "object") {
        // Preserve Nest / app-shaped payloads (e.g. { code: "POSSIBLE_DUPLICATE", ... })
        body = { ...(raw as Record<string, unknown>) };
        if (body.statusCode === undefined) body.statusCode = status;
      }
    } else if (exception instanceof Error) {
      this.logger.error({
        msg: "Unhandled exception",
        requestId,
        method: req.method,
        path,
        name: exception.name,
        errMessage: String(exception.message ?? "").slice(0, 300),
      });
    } else {
      this.logger.error({
        msg: "Unhandled non-Error throw",
        requestId,
        method: req.method,
        path,
      });
    }

    // Never leak internals on the wire
    delete body.stack;
    delete body.stackTrace;
    if (typeof body.message === "string" && /prisma|sqlstate|password|secret/i.test(body.message)) {
      body.message = status >= 500 ? "Internal server error" : body.message;
    }

    if (requestId) body.requestId = requestId;

    if (status >= 500) {
      this.logger.error({ msg: "HTTP 5xx", requestId, method: req.method, path, status });
    } else if (status >= 400) {
      this.logger.warn({ msg: "HTTP 4xx", requestId, method: req.method, path, status });
    }

    res.status(status).json(body);
  }
}
