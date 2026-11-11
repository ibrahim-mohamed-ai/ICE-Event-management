import { ConflictException, Logger } from "@nestjs/common";

export interface TransactionRetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  operationName?: string;
}

export function isTransientTransactionError(err: any): boolean {
  if (!err) return false;
  const code = err.code || err.originalCode;
  const message = (err.message || "").toLowerCase();

  // Prisma write conflict or deadlock
  if (code === "P2034") return true;

  // MySQL deadlock (1213) or lock wait timeout (1205)
  if (code === 1213 || code === 1205 || code === "1213" || code === "1205" || code === "ER_LOCK_DEADLOCK") return true;

  if (
    message.includes("deadlock found when trying to get lock") ||
    message.includes("lock wait timeout exceeded") ||
    message.includes("write conflict or a deadlock") ||
    message.includes("restart transaction")
  ) {
    return true;
  }

  return false;
}

export async function withTransactionRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: TransactionRetryOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const initialDelayMs = options.initialDelayMs ?? 40;
  const maxDelayMs = options.maxDelayMs ?? 300;
  const opName = options.operationName ?? "Transaction";
  const logger = new Logger("TransactionRetry");

  let lastError: any;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation(attempt);
    } catch (err: any) {
      lastError = err;

      if (isTransientTransactionError(err) && attempt < maxRetries) {
        const jitter = Math.floor(Math.random() * 30);
        const delay = Math.min(initialDelayMs * Math.pow(1.5, attempt - 1) + jitter, maxDelayMs);
        logger.warn(
          `[${opName}] Transient lock conflict / deadlock on attempt ${attempt}/${maxRetries}. Retrying in ${delay}ms... (Error: ${err.message})`,
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }

      // Non-transient error or retries exhausted
      if (isTransientTransactionError(err)) {
        logger.error(
          `[${opName}] Exceeded maximum retry attempts (${maxRetries}) due to continuous lock conflicts: ${err.message}`,
        );
        throw new ConflictException(
          `The request could not be completed due to concurrent transaction lock contention. Please try again.`,
        );
      }

      throw err;
    }
  }

  throw lastError;
}
