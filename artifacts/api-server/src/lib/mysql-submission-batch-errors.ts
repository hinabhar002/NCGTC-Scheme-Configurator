import type { PoolConnection, RowDataPacket } from "mysql2/promise";

interface MysqlSubmissionBatchRowFailure {
  rowId: string;
  rowNumber: number | null;
  messages: string[];
}

function parseJson<T>(value: unknown): T {
  if (typeof value === "string") return JSON.parse(value) as T;
  return value as T;
}

export async function persistMysqlSubmissionBatchFailure(
  connection: PoolConnection,
  batchId: string,
  mliId: string,
  failureMessage: string,
  rowFailure?: MysqlSubmissionBatchRowFailure,
): Promise<void> {
  await connection.beginTransaction();
  try {
    const [batchRows] = await connection.execute<RowDataPacket[]>(
      `SELECT status, file_messages
         FROM scheme_submission_batches
        WHERE batch_id = ? AND BINARY mli_id = BINARY ?
        FOR UPDATE`,
      [batchId, mliId],
    );
    const batch = batchRows[0];
    const status = String(batch?.["status"] || "");
    if (!batch || !["validated", "blocked"].includes(status)) {
      await connection.commit();
      return;
    }

    const message = failureMessage.trim().slice(0, 4000);
    const batchMessage = rowFailure?.rowNumber != null && !message.startsWith(`Row ${rowFailure.rowNumber}`)
      ? `Row ${rowFailure.rowNumber}: ${message}`
      : message;
    const fileMessages = parseJson<string[]>(batch["file_messages"] || []);
    const nextFileMessages = Array.from(new Set([...fileMessages, batchMessage].filter(Boolean)));

    if (rowFailure) {
      const [stagedRows] = await connection.execute<RowDataPacket[]>(
        `SELECT validation_messages, validation_status
           FROM scheme_submission_batch_rows
          WHERE batch_id = ? AND row_id = ?
          FOR UPDATE`,
        [batchId, rowFailure.rowId],
      );
      const stagedRow = stagedRows[0];
      if (stagedRow && String(stagedRow["validation_status"]) !== "committed") {
        const rowMessages = parseJson<string[]>(stagedRow["validation_messages"] || []);
        const failureMessages = rowFailure.messages.map((item) => item.trim()).filter(Boolean);
        if (!failureMessages.length) failureMessages.push(message);
        const nextRowMessages = Array.from(new Set([...rowMessages, ...failureMessages]));
        await connection.execute(
          `UPDATE scheme_submission_batch_rows
              SET validation_messages = ?, validation_status = 'invalid'
            WHERE batch_id = ? AND row_id = ?`,
          [JSON.stringify(nextRowMessages), batchId, rowFailure.rowId],
        );
        await connection.execute(
          `UPDATE scheme_response_values
              SET status = 'failed', validation_remarks = ?, updated_at = CURRENT_TIMESTAMP(3)
            WHERE id = ? AND batch_id = ?`,
          [nextRowMessages.join("\n"), rowFailure.rowId, batchId],
        );
      }
    }

    await connection.execute(
      `UPDATE scheme_submission_batches
          SET status = 'blocked', file_messages = ?
        WHERE batch_id = ? AND BINARY mli_id = BINARY ?`,
      [JSON.stringify(nextFileMessages), batchId, mliId],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}
